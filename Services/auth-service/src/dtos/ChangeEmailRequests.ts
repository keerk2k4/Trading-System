import { IsEmail, IsString, Matches, MaxLength } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

// POST /auth/me/email/otp: proves it is the account owner (password) and
// names the new address, which the code is then emailed to.
export class RequestEmailChangeRequest {
  @ApiProperty({ maxLength: 128, description: "The user's current password." })
  @IsString()
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty({ maxLength: 254, example: 'priya.menon@example.com' })
  @IsEmail()
  @MaxLength(254)
  newEmail!: string;
}

// PUT /auth/me/email: the code emailed to newEmail; it only matches the
// address it was sent to.
export class ConfirmEmailChangeRequest {
  @ApiProperty({ maxLength: 254, example: 'priya.menon@example.com' })
  @IsEmail()
  @MaxLength(254)
  newEmail!: string;

  @ApiProperty({ pattern: '^\\d{6}$', example: '482913' })
  @Matches(/^\d{6}$/, { message: "otp must be a 6-digit code" })
  otp!: string;
}
