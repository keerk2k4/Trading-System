package com.tradingsystem.spring_boot_app.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Emails the customer when an admin changes their account's status, through
 * auth-service, which owns the address and writes the text.
 *
 * <p>After commit only: a change that rolls back never emails anyone. Async,
 * so the admin's request does not wait on auth-service or the mail server. A
 * failed email is logged and not retried; the change itself stands.
 */
@Component
public class AccountStatusEmailListener {

    private static final Logger LOGGER = LoggerFactory.getLogger(AccountStatusEmailListener.class);

    private final AuthServiceEmailClient email;

    public AccountStatusEmailListener(AuthServiceEmailClient email) {
        this.email = email;
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onStatusChanged(AccountStatusChangedEvent event) {
        if (event.userId() == null || event.accountNumber() == null) {
            LOGGER.warn("Account {} status email not sent: no account holder", event.accountId());
            return;
        }
        boolean sent = email.sendAccountStatusEmail(
                event.userId(), event.accountNumber(), event.toStatus(), event.reason());
        if (sent) {
            LOGGER.info("Account {} status email sent ({})", event.accountId(), event.toStatus());
        } else {
            LOGGER.warn("Account {} status email not sent ({})", event.accountId(), event.toStatus());
        }
    }
}
