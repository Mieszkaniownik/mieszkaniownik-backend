import { ValidatorConstraint, registerDecorator } from "class-validator";
import { isAllowedWebhookUrl } from "./safe-webhook";
import type {
  ValidationOptions,
  ValidatorConstraintInterface,
} from "class-validator";

@ValidatorConstraint({ name: "IsDiscordWebhook", async: false })
export class IsDiscordWebhookConstraint
  implements ValidatorConstraintInterface
{
  validate(value: unknown): boolean {
    if (typeof value !== "string" || value.trim() === "") {
      return true;
    }

    return isAllowedWebhookUrl(value);
  }

  defaultMessage(): string {
    return "discordWebhook must be a Discord webhook URL (https://discord.com/api/webhooks/...)";
  }
}

export function IsDiscordWebhook(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: "IsDiscordWebhook",
      target: object.constructor,
      propertyName,
      options,
      validator: IsDiscordWebhookConstraint,
    });
  };
}
