package com.tradingsystem.spring_boot_app.security;

import io.jsonwebtoken.JwtBuilder;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JwtTokenProviderTest {

    private static final String SECRET =
            "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private static final SecretKey SIGNING_KEY = Keys.hmacShaKeyFor(SECRET.getBytes(StandardCharsets.UTF_8));
    private static final SecretKey OTHER_SIGNING_KEY = Keys.hmacShaKeyFor(
            "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789".getBytes(StandardCharsets.UTF_8));

    private JwtTokenProvider provider;

    @BeforeEach
    void setUp() {
        provider = new JwtTokenProvider(SECRET);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"too-short", "1234567890123456789012345678901"})
    void constructorRejectsSecretsShorterThan256Bits(String secret) {
        IllegalArgumentException failure = assertThrows(IllegalArgumentException.class,
                () -> new JwtTokenProvider(secret));

        assertEquals("JWT secret must be at least 32 characters", failure.getMessage());
    }

    @Test
    void extractsSmallNumericAccountIdClaim() {
        String token = signedToken(42, futureExpiration(), SIGNING_KEY);

        assertEquals(42L, provider.extractAccountId(token));
    }

    @Test
    void extractsLargeNumericAccountIdClaim() {
        String token = signedToken(4_294_967_296L, futureExpiration(), SIGNING_KEY);

        assertEquals(4_294_967_296L, provider.extractAccountId(token));
    }

    @Test
    void rejectsTokenWithoutAccountIdClaim() {
        String token = signedToken(null, futureExpiration(), SIGNING_KEY);

        assertNull(provider.extractAccountId(token));
    }

    @Test
    void rejectsNonNumericAccountIdClaim() {
        String token = signedToken("not-an-account", futureExpiration(), SIGNING_KEY);

        assertNull(provider.extractAccountId(token));
    }

    @Test
    void rejectsExpiredToken() {
        String token = signedToken(42L, Date.from(Instant.now().minusSeconds(60)), SIGNING_KEY);

        assertNull(provider.extractAccountId(token));
    }

    @Test
    void rejectsTokenSignedWithAnotherSecret() {
        String token = signedToken(42L, futureExpiration(), OTHER_SIGNING_KEY);

        assertNull(provider.extractAccountId(token));
    }

    @Test
    void rejectsTokenSignedWithNonHs256Algorithm() {
        JwtBuilder builder = Jwts.builder()
                .subject("user-42")
                .claim("accountId", 42L)
                .expiration(futureExpiration());
        String token = builder.signWith(SIGNING_KEY, Jwts.SIG.HS512).compact();

        assertNull(provider.extractAccountId(token));
    }

    @Test
    void rejectsUnsignedToken() {
        String token = Jwts.builder()
                .subject("user-42")
                .claim("accountId", 42L)
                .expiration(futureExpiration())
                .compact();

        assertNull(provider.extractAccountId(token));
    }

    @Test
    void rejectsMalformedToken() {
        assertNull(provider.extractAccountId("not-a-jwt"));
    }

    @ParameterizedTest
    @NullAndEmptySource
    void rejectsNullOrEmptyToken(String token) {
        assertNull(provider.extractAccountId(token));
    }

    @Test
    void extractsRolesClaimAsUppercase() {
        String token = tokenWithRoles(List.of("admin", "Customer"), SIGNING_KEY);

        assertEquals(List.of("ADMIN", "CUSTOMER"), provider.extractRoles(token));
    }

    @Test
    void returnsNoRolesWhenClaimIsMissing() {
        String token = signedToken(42L, futureExpiration(), SIGNING_KEY);

        assertEquals(List.of(), provider.extractRoles(token));
    }

    @Test
    void returnsNoRolesForTokenSignedWithAnotherSecret() {
        String token = tokenWithRoles(List.of("ADMIN"), OTHER_SIGNING_KEY);

        assertEquals(List.of(), provider.extractRoles(token));
    }

    @Test
    void returnsNoRolesForExpiredToken() {
        String token = Jwts.builder()
                .subject("admin-under-test")
                .claim("accountId", 0)
                .claim("roles", List.of("ADMIN"))
                .expiration(Date.from(Instant.now().minusSeconds(60)))
                .signWith(SIGNING_KEY, Jwts.SIG.HS256)
                .compact();

        assertEquals(List.of(), provider.extractRoles(token));
    }

    @Test
    void acceptsAdminTokenWhoseAccountIdIsZero() {
        String token = tokenWithRoles(List.of("ADMIN"), SIGNING_KEY);

        assertEquals(0L, provider.extractAccountId(token));
    }

    @Test
    void extractsTheSubjectOfAValidToken() {
        assertEquals("admin-under-test", provider.extractSubject(tokenWithRoles(List.of("ADMIN"), SIGNING_KEY)));
    }

    @Test
    void returnsNoSubjectForATokenSignedWithAnotherSecret() {
        assertNull(provider.extractSubject(tokenWithRoles(List.of("ADMIN"), OTHER_SIGNING_KEY)));
    }

    @Test
    void extractsSingleStringRolesClaim() {
        String token = Jwts.builder()
                .subject("user-under-test")
                .claim("accountId", 5)
                .claim("roles", " customer ")
                .expiration(futureExpiration())
                .signWith(SIGNING_KEY, Jwts.SIG.HS256)
                .compact();

        assertEquals(List.of("CUSTOMER"), provider.extractRoles(token));
    }

    @Test
    void ignoresNonStringEntriesAndNonListRolesClaims() {
        String mixed = Jwts.builder()
                .claim("roles", List.of("admin", 7))
                .expiration(futureExpiration())
                .signWith(SIGNING_KEY, Jwts.SIG.HS256)
                .compact();
        String numeric = Jwts.builder()
                .claim("roles", 7)
                .expiration(futureExpiration())
                .signWith(SIGNING_KEY, Jwts.SIG.HS256)
                .compact();

        assertEquals(List.of("ADMIN"), provider.extractRoles(mixed));
        assertEquals(List.of(), provider.extractRoles(numeric));
    }

    @Test
    void internalServiceTokenIsSignedForAuthInternalScope() {
        String token = provider.createInternalServiceToken();

        var claims = Jwts.parser().verifyWith(SIGNING_KEY).build().parseSignedClaims(token);
        assertEquals("HS256", claims.getHeader().getAlgorithm());
        assertEquals("order-service", claims.getPayload().getIssuer());
        assertEquals("order-service", claims.getPayload().get("service", String.class));
        assertEquals("auth-internal", claims.getPayload().get("scope", String.class));
        assertTrue(claims.getPayload().getExpiration().after(new Date()));
    }

    @Test
    void ownInternalTokenIsNotAcceptedAsAnAuthServiceToken() {
        assertFalse(provider.validateInternalServiceToken(provider.createInternalServiceToken()));
    }

    @Test
    void acceptsInternalTokenFromAuthService() {
        assertTrue(provider.validateInternalServiceToken(internalToken("auth-service", SIGNING_KEY, Jwts.SIG.HS256)));
    }

    @Test
    void rejectsInternalTokenFromAnotherService() {
        assertFalse(provider.validateInternalServiceToken(internalToken("billing", SIGNING_KEY, Jwts.SIG.HS256)));
    }

    @Test
    void rejectsInternalTokenWithoutServiceClaim() {
        assertFalse(provider.validateInternalServiceToken(internalToken(null, SIGNING_KEY, Jwts.SIG.HS256)));
    }

    @Test
    void rejectsInternalTokenSignedWithAnotherSecret() {
        assertFalse(provider.validateInternalServiceToken(
                internalToken("auth-service", OTHER_SIGNING_KEY, Jwts.SIG.HS256)));
    }

    @Test
    void rejectsInternalTokenSignedWithNonHs256Algorithm() {
        assertFalse(provider.validateInternalServiceToken(internalToken("auth-service", SIGNING_KEY, Jwts.SIG.HS512)));
    }

    @Test
    void rejectsExpiredInternalToken() {
        String token = Jwts.builder()
                .claim("service", "auth-service")
                .expiration(Date.from(Instant.now().minusSeconds(60)))
                .signWith(SIGNING_KEY, Jwts.SIG.HS256)
                .compact();

        assertFalse(provider.validateInternalServiceToken(token));
    }

    @Test
    void rejectsUnsignedInternalToken() {
        String token = Jwts.builder()
                .claim("service", "auth-service")
                .expiration(futureExpiration())
                .compact();

        assertFalse(provider.validateInternalServiceToken(token));
    }

    @Test
    void rejectsMalformedInternalToken() {
        assertFalse(provider.validateInternalServiceToken("not-a-jwt"));
    }

    @ParameterizedTest
    @NullAndEmptySource
    void rejectsNullOrEmptyInternalToken(String token) {
        assertFalse(provider.validateInternalServiceToken(token));
    }

    private static String internalToken(String service, SecretKey key, io.jsonwebtoken.security.MacAlgorithm alg) {
        JwtBuilder builder = Jwts.builder().issuer("auth-service").expiration(futureExpiration());
        if (service != null) {
            builder.claim("service", service);
        }
        return builder.signWith(key, alg).compact();
    }

    private static String tokenWithRoles(List<String> roles, SecretKey key) {
        return Jwts.builder()
                .subject("admin-under-test")
                .claim("accountId", 0)
                .claim("roles", roles)
                .expiration(futureExpiration())
                .signWith(key, Jwts.SIG.HS256)
                .compact();
    }

    private static String signedToken(Object accountId, Date expiration, SecretKey key) {
        JwtBuilder builder = Jwts.builder().subject("user-under-test");
        if (accountId != null) {
            builder.claim("accountId", accountId);
        }
        if (expiration != null) {
            builder.expiration(expiration);
        }
        return builder.signWith(key, Jwts.SIG.HS256).compact();
    }

    private static Date futureExpiration() {
        return Date.from(Instant.now().plusSeconds(300));
    }
}
