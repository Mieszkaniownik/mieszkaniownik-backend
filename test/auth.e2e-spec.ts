import request from "supertest";
import type { App } from "supertest/types";

import type { INestApplication } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { Test } from "@nestjs/testing";

import { AppModule } from "./../src/app.module";
import { DatabaseService } from "./../src/database/database.service";
import { EmailService } from "./../src/notification/services/email.service";

jest.mock("puppeteer", () => ({ launch: jest.fn() }));

if (process.env.DATABASE_URL_TEST !== undefined) {
  process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
}
process.env.SCRAPER_ENABLED = "false";
process.env.NOTIFICATIONS_ENABLED = "false";
process.env.DISCORD_BOT_TOKEN = "";
process.env.OTODOM_EMAIL = "";
process.env.OTODOM_PASSWORD = "";

describe("Auth and access control (e2e)", () => {
  let app: INestApplication<App>;
  let database: DatabaseService;
  const email = `e2e-${String(Date.now())}@example.com`;
  const password = "E2eTest123!";

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EmailService)
      .useValue({ sendEmail: jest.fn().mockResolvedValue(true) })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    database = app.get(DatabaseService);
  });

  afterAll(async () => {
    await database.user.deleteMany({ where: { email } });
    await app.close();
  });

  it("registers and logs in", async () => {
    await request(app.getHttpServer())
      .post("/auth/register")
      .send({ email, password, name: "E2E", surname: "Test" })
      .expect(201);

    await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email, password })
      .expect(200)
      .expect((response) => {
        expect(response.body).toHaveProperty("token");
      });
  });

  it("rejects a wrong password", async () => {
    await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email, password: "WrongPass1!" })
      .expect(401);
  });

  it("protects the user listing", async () => {
    await request(app.getHttpServer()).get("/users").expect(401);
  });

  it("protects notifications", async () => {
    await request(app.getHttpServer()).get("/notifications").expect(401);
  });
});
