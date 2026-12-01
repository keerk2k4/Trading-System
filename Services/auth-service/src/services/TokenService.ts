import { Injectable } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import { requireEnv, requireIntEnv } from "../config/env.js";

interface TokenPayload {
  sub: string; // UUID user identifier
  accountId: number;
  roles: string[];
  iat: number;
  exp: number;
  iss: string;
}

interface VerifyResult {
  valid: boolean;
  payload?: TokenPayload;
  error?: string;
}

interface InternalServiceTokenPayload {
  service: string;
  scope: string;
  iat: number;
  exp: number;
  iss: string;
}

@Injectable()
export class TokenService {
  private readonly SECRET = requireEnv("JWT_SECRET");
  private readonly ISSUER = requireEnv("JWT_ISSUER");
  private readonly ACCESS_TOKEN_EXPIRY = requireIntEnv("JWT_ACCESS_TOKEN_EXPIRY_SECONDS");
  private readonly REFRESH_TOKEN_EXPIRY = requireIntEnv("JWT_REFRESH_TOKEN_EXPIRY_SECONDS");
  private readonly INTERNAL_ACCESS_TOKEN_EXPIRY = requireIntEnv("JWT_INTERNAL_ACCESS_TOKEN_EXPIRY_SECONDS");

  createAccessToken(sub: string, accountId: number, roles: string[]): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: TokenPayload = {
      sub,
      accountId,
      roles,
      iat: now,
      exp: now + this.ACCESS_TOKEN_EXPIRY,
      iss: this.ISSUER,
    };

    return jwt.sign(payload, this.SECRET, { algorithm: "HS256" });
  }

  createInternalAccessToken(): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: InternalServiceTokenPayload = {
      service: "auth-service",
      scope: "trade-internal",
      iat: now,
      exp: now + this.INTERNAL_ACCESS_TOKEN_EXPIRY,
      iss: this.ISSUER,
    };

    console.log("[TokenService] Creating internal access token", {
      service: payload.service,
      scope: payload.scope,
      iss: payload.iss,
      exp: payload.exp,
      iat: payload.iat,
    });

    return jwt.sign(payload, this.SECRET, { algorithm: "HS256" });
  }

  /**
   * Verifies a service-to-service token sent TO auth-service (e.g. order-service
   * asking for a notification email). It must be signed with the shared secret,
   * issued by `service` and carry `scope`. Customer access tokens and the
   * tokens auth-service itself issues for the Trade API never match.
   */
  verifyInternalServiceToken(token: string, service: string, scope: string): boolean {
    try {
      const payload = jwt.verify(token, this.SECRET, {
        algorithms: ["HS256"],
        issuer: service,
      }) as Partial<InternalServiceTokenPayload>;
      return payload.service === service && payload.scope === scope;
    } catch {
      return false;
    }
  }

  verifyAccessToken(token: string): VerifyResult {
    try {
      const payload = jwt.verify(token, this.SECRET, {
        algorithms: ["HS256"],
        issuer: this.ISSUER,
      }) as TokenPayload;

      return { valid: true, payload };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      return { valid: false, error: errorMessage };
    }
  }

  decodeToken(token: string): TokenPayload | null {
    try {
      const decoded = jwt.decode(token) as TokenPayload | null;
      return decoded;
    } catch {
      return null;
    }
  }

  getAccessTokenExpiry(): number {
    return this.ACCESS_TOKEN_EXPIRY;
  }

  getRefreshTokenExpiry(): number {
    return this.REFRESH_TOKEN_EXPIRY;
  }
}
