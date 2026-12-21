import { Injectable } from '@nestjs/common';
import { Expose } from 'class-transformer';
import { registerDecorator, ValidationOptions, ValidatorConstraint, ValidatorConstraintInterface, ValidationArguments } from 'class-validator';
import { IsEmailAddress, AsString, NotBlank } from '../common/validation';
import { UsersRepository } from './users.repository';

// @DuplicatedEmailConstraint / @DuplicatedUsernameConstraint: free unless another user has it ("" and null pass).
@ValidatorConstraint({ name: 'Duplicated', async: true })
@Injectable()
export class NotTakenConstraint implements ValidatorConstraintInterface {
  constructor(private readonly users: UsersRepository) {}
  async validate(value: string | null, args: ValidationArguments) {
    if (!value) return true;
    return !(await (args.constraints[0] === 'email' ? this.users.byEmail(value) : this.users.byUsername(value)));
  }
}
const NotTaken = (field: 'email' | 'username', message: string, options?: ValidationOptions) => (target: object, propertyName: string) =>
  registerDecorator({ target: target.constructor, propertyName, constraints: [field], options: { message, ...options }, validator: NotTakenConstraint });

export class RegisterDto {
  @AsString() @NotBlank() @IsEmailAddress() @NotTaken('email', 'duplicated email') email!: string;
  @AsString() @NotBlank() @NotTaken('username', 'duplicated username') username!: string;
  @AsString() @NotBlank() password!: string;
}

export class LoginDto {
  @AsString() @NotBlank() @IsEmailAddress() email!: string;
  @AsString() @NotBlank() password!: string;
}

// Absent fields are "" (the legacy defaults); only non-empty values change anything.
export class UpdateUserDto {
  @AsString() @IsEmailAddress() email: string | null = '';
  @AsString() password: string | null = '';
  @AsString() username: string | null = '';
  @AsString() bio: string | null = '';
  @AsString() image: string | null = '';
}

export class UserJson {
  @Expose() email!: string;
  @Expose() username!: string;
  @Expose() bio!: string | null;
  @Expose() image!: string | null;
  @Expose() token!: string | undefined;
}
