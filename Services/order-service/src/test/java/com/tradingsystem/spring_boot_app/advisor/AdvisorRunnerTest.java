package com.tradingsystem.spring_boot_app.advisor;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tradingsystem.spring_boot_app.advisor.dto.AdviceRequest;
import com.tradingsystem.spring_boot_app.advisor.dto.AdviceResponse;
import com.tradingsystem.spring_boot_app.advisor.dto.AdvisorHolding;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/**
 * Runs the real advisor script against the saved candles, with the default
 * paths (tests run from Services/order-service, like spring-boot:run).
 * Skipped when python is not on the PATH.
 */
class AdvisorRunnerTest {

    // Strict, like the application's mapper (spring.jackson.deserialization.fail-on-unknown-properties=true).
    private static final ObjectMapper JSON = new ObjectMapper().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);

    private static AdvisorRunner runner(String python) {
        return new AdvisorRunner(python, "../advisor-service/src", "../../Frontend/frontend-app/public/candles",
                Duration.ofSeconds(60), JSON);
    }

    private static boolean pythonAvailable() {
        try {
            Process process = new ProcessBuilder("python", "--version").start();
            return process.waitFor(10, TimeUnit.SECONDS) && process.exitValue() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    @Test
    void runsTheScriptAndReadsItsAdvice() {
        assumeTrue(pythonAvailable(), "python is not on the PATH");

        AdviceResponse advice = runner("python").run(new AdviceRequest(List.of(
                new AdvisorHolding("AAPL", 12, new BigDecimal("277.55"), null),
                new AdvisorHolding("ZZZZ", 1, new BigDecimal("5"), null)),
                new BigDecimal("1000"), new BigDecimal("0.05")));

        assertThat(advice.horizonDays()).isEqualTo(63);
        assertThat(advice.holdings()).extracting("symbol").containsExactly("AAPL");
        assertThat(advice.holdings().get(0).reasons()).isNotEmpty();
        assertThat(advice.summary()).anyMatch(line -> line.contains("ZZZZ"));
    }

    @Test
    void missingPythonIsUnavailable() {
        assertThatThrownBy(() -> runner("python-that-does-not-exist").run(
                new AdviceRequest(List.of(), BigDecimal.ZERO, new BigDecimal("0.05"))))
                .isInstanceOf(AdvisorUnavailableException.class)
                .hasMessageContaining("Could not start");
    }
}
