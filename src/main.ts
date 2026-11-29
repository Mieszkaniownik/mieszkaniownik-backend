import { corsOriginCallback } from "./cors-origin";
import "dotenv/config";
import helmet from "helmet";

import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";

import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { validationExceptionFactory } from "./common/validation-exception.factory";
import { rejectNullBytes } from "./common/reject-null-bytes.middleware";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.use(helmet({ contentSecurityPolicy: false }));
  app.set("trust proxy", 1);
  app.use(rejectNullBytes);
  app.useGlobalFilters(new AllExceptionsFilter());

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: validationExceptionFactory,
      forbidUnknownValues: true,
    }),
  );

  app.enableCors({
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Cache-Control",
      "Accept",
      "Accept-Encoding",
      "Accept-Language",
      "Connection",
    ],
    exposedHeaders: ["Cache-Control", "Connection", "Content-Type"],
    origin: corsOriginCallback,
    preflightContinue: false,
    credentials: true,
  });

  const enableSwagger =
    process.env.ENABLE_SWAGGER === "true" ||
    (process.env.ENABLE_SWAGGER === undefined &&
      process.env.NODE_ENV !== "production");

  if (enableSwagger) {
    const config = new DocumentBuilder()
      .setTitle("API Mieszkaniownik")
      .setDescription(
        `Mieszkaniownik is a solution designed for students looking for an apartment or room to rent. With the current turnover of rental offers on platforms like OLX, every second counts. Why spend hours refreshing the website when you can simply create an alert, specify what kind of apartment you're interested in and your budget? Then, as soon as an offer appears, you'll receive a notification via email or Discord with all the most important information.`,
      )
      .setVersion("1.0")
      .addTag("api")
      .addBearerAuth(
        { type: "http", scheme: "bearer", bearerFormat: "JWT" },
        "access-token",
      )
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup("api", app, document);
  }

  await app.listen(process.env.PORT ?? 5001);
}
void bootstrap();
