package com.tradingsystem.spring_boot_app.advisor;

/** The advisor script could not be run or did not answer: answered as 503 ADV-503. */
public class AdvisorUnavailableException extends RuntimeException {
    public AdvisorUnavailableException(String message) {
        super(message);
    }

    public AdvisorUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
