import { IsIn, IsNotEmpty, IsString, IsUUID, MaxLength } from "class-validator";

/**
 * Body of POST /internal/notifications/account-status (order-service only),
 * sent after an admin changes a trading account's status. Carries the user to
 * notify, never an address; the email text is written here, not by the caller.
 */
export class AccountStatusEmailRequest {
  @IsUUID()
  userId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  accountNumber!: string;

  @IsIn(["ACTIVE", "SUSPENDED", "BLOCKED", "CLOSED"])
  toStatus!: string;

  // The admin's reason, at most 500 characters (trade-admin-api.yaml).
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
