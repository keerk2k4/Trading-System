package com.tradingsystem.spring_boot_app.notification;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@DisplayName("AccountStatusEmailListener emails the customer about a status change")
class AccountStatusEmailListenerTest {

    private static final String USER_ID = "8f14e45f-ceea-4c1b-9d3b-1a2b3c4d5e6f";

    private AuthServiceEmailClient email;
    private AccountStatusEmailListener listener;

    @BeforeEach
    void setUp() {
        email = mock(AuthServiceEmailClient.class);
        listener = new AccountStatusEmailListener(email);
    }

    @Test
    @DisplayName("asks auth-service to email the holder the new status and reason")
    void emailsTheHolder() {
        listener.onStatusChanged(new AccountStatusChangedEvent(6L, USER_ID, "ACC-6", "SUSPENDED", "Chargeback"));

        verify(email).sendAccountStatusEmail(USER_ID, "ACC-6", "SUSPENDED", "Chargeback");
    }

    @Test
    @DisplayName("a failed email does not throw")
    void failureIsSwallowed() {
        when(email.sendAccountStatusEmail(anyString(), anyString(), anyString(), anyString())).thenReturn(false);

        listener.onStatusChanged(new AccountStatusChangedEvent(6L, USER_ID, "ACC-6", "BLOCKED", "Fraud check"));

        verify(email).sendAccountStatusEmail(USER_ID, "ACC-6", "BLOCKED", "Fraud check");
    }

    @Test
    @DisplayName("an account with no holder sends nothing")
    void noHolderSendsNothing() {
        listener.onStatusChanged(new AccountStatusChangedEvent(6L, null, "ACC-6", "CLOSED", "Closed"));

        verify(email, never()).sendAccountStatusEmail(anyString(), anyString(), anyString(), anyString());
    }
}
