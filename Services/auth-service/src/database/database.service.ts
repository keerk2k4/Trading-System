import { Injectable, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { Pool } from "pg";
import { requireEnv } from "../config/env.js";

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private pool!: Pool;

  async onModuleInit() {
    const connectionString = this.resolveConnectionString();

    this.pool = new Pool({ connectionString });

    this.pool.on("error", (err) => {
      console.error("Unexpected error on idle client", err);
    });
    console.log("Database pool initialized successfully");
  }

  async onModuleDestroy() {
    if (this.pool) {
      await this.pool.end();
      console.log("Database pool closed");
    }
  }

  getPool(): Pool {
    return this.pool;
  }

  async query(text: string, params?: unknown[]): Promise<any> {
    return this.pool.query(text, params);
  }

  private resolveConnectionString(): string {
    const connectionString = requireEnv("AUTH_DB_URL");
    if (!this.hasUsablePassword(connectionString)) {
      throw new Error("AUTH_DB_URL must include a username and password in the PostgreSQL connection string.");
    }
    return connectionString;
  }

  private hasUsablePassword(connectionString?: string): boolean {
    if (!connectionString) {
      return false;
    }

    try {
      const parsed = new URL(connectionString);
      return Boolean(parsed.username) && parsed.password.length > 0;
    } catch {
      return false;
    }
  }

}
