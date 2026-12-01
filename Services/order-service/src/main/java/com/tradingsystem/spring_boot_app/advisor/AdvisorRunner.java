package com.tradingsystem.spring_boot_app.advisor;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tradingsystem.spring_boot_app.advisor.dto.AdviceRequest;
import com.tradingsystem.spring_boot_app.advisor.dto.AdviceResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Runs the Python advisor (Services/advisor-service) once per request:
 * {@code python -m advisor_service}, the request as JSON on stdin, the advice
 * as JSON on stdout. All of the advisor's calculations live in that script;
 * this class only starts it and reads the answer.
 *
 * <p>Any failure (python missing, a non-zero exit, a timeout, unreadable
 * output) is an {@link AdvisorUnavailableException}, with the script's output
 * logged.
 */
@Component
public class AdvisorRunner {

    private static final Logger LOGGER = LoggerFactory.getLogger(AdvisorRunner.class);

    private final String python;
    private final Path sourceDir;
    private final Path candlesDir;
    private final Duration timeout;
    private final ObjectMapper json;
    private final Executor readers = Executors.newVirtualThreadPerTaskExecutor();

    public AdvisorRunner(@Value("${app.advisor.python}") String python,
                         @Value("${app.advisor.source-dir}") String sourceDir,
                         @Value("${app.advisor.candles-dir}") String candlesDir,
                         @Value("${app.advisor.timeout}") Duration timeout,
                         ObjectMapper json) {
        this.python = python;
        this.sourceDir = Path.of(sourceDir).toAbsolutePath().normalize();
        this.candlesDir = Path.of(candlesDir).toAbsolutePath().normalize();
        this.timeout = timeout;
        this.json = json;
        if (!Files.isDirectory(this.sourceDir.resolve("advisor_service"))) {
            LOGGER.warn("Advisor script not found under {} (app.advisor.source-dir); advice will be unavailable",
                    this.sourceDir);
        }
        if (!Files.isDirectory(this.candlesDir)) {
            LOGGER.warn("Advisor candles not found at {} (app.advisor.candles-dir)", this.candlesDir);
        }
    }

    public AdviceResponse run(AdviceRequest request) {
        ProcessBuilder builder = new ProcessBuilder(List.of(python, "-m", "advisor_service"));
        builder.environment().put("PYTHONPATH", sourceDir.toString());
        builder.environment().put("ADVISOR_CANDLES_DIR", candlesDir.toString());
        builder.environment().put("PYTHONIOENCODING", "utf-8");

        Process process;
        try {
            process = builder.start();
        } catch (IOException e) {
            throw new AdvisorUnavailableException("Could not start '" + python + "' (app.advisor.python)", e);
        }
        try {
            // Read both streams while the script runs, so a full pipe can never block it.
            CompletableFuture<String> stdout = drain(process.getInputStream());
            CompletableFuture<String> stderr = drain(process.getErrorStream());
            try (OutputStream stdin = process.getOutputStream()) {
                stdin.write(json.writeValueAsBytes(request));
            }
            if (!process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS)) {
                throw new AdvisorUnavailableException("Advisor script timed out after " + timeout);
            }
            String out = stdout.get(5, TimeUnit.SECONDS);
            String err = stderr.get(5, TimeUnit.SECONDS);
            if (process.exitValue() != 0) {
                LOGGER.error("Advisor script exited with {}: {} {}", process.exitValue(), out, err);
                throw new AdvisorUnavailableException("Advisor script exited with " + process.exitValue());
            }
            return json.readValue(out, AdviceResponse.class);
        } catch (JsonProcessingException e) {
            throw new AdvisorUnavailableException("Advisor script printed unreadable output", e);
        } catch (IOException | ExecutionException | TimeoutException e) {
            throw new AdvisorUnavailableException("Could not talk to the advisor script", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AdvisorUnavailableException("Interrupted while waiting for the advisor script", e);
        } finally {
            process.destroyForcibly();
        }
    }

    private CompletableFuture<String> drain(InputStream stream) {
        return CompletableFuture.supplyAsync(() -> {
            try (stream) {
                return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }, readers);
    }
}
