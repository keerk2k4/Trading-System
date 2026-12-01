package com.tradingsystem.spring_boot_app.notification;

/**
 * An admin changed a trading account's status. Published inside the status
 * change's transaction; {@link AccountStatusEmailListener} acts on it only
 * once that transaction has committed.
 *
 * @param userId        the account holder's Auth user id
 * @param accountNumber the account number the customer knows
 * @param toStatus      the new status
 * @param reason        the admin's reason, as recorded in the audit trail
 */
public record AccountStatusChangedEvent(
        long accountId,
        String userId,
        String accountNumber,
        String toStatus,
        String reason) {
}
