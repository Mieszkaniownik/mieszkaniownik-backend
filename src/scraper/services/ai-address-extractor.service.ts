import { Injectable, Logger } from "@nestjs/common";

import type { AddressExtractionResult } from "../dto/address-extraction.interface";

interface aiResponse {
  street?: string;
  streetNumber?: string;
  estateName?: string;
  confidence?: "high" | "medium" | "low" | "none";
  found: boolean;
}

interface ChatOptions {
  maxTokens: number;
  temperature: number;
  json?: boolean;
}

interface GroqChatCompletionResponse {
  choices?: { message?: { content?: string } }[];
}

const MAX_RETRY_WAIT_MS = 20_000;
const MAX_PAUSE_MS = 15 * 60_000;

class AiPausedError extends Error {}

const DEFAULT_MODEL = "qwen/qwen3.8-27b";
const DEFAULT_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

@Injectable()
export class aiAddressExtractorService {
  private readonly logger = new Logger(aiAddressExtractorService.name);
  private readonly apiKey: string | null;
  private readonly model: string;
  private readonly endpointUrl: string;
  private pausedUntil = 0;
  private readonly extraBody: Record<string, unknown>;

  constructor() {
    this.extraBody = this.parseExtraBody(process.env.AI_EXTRA_BODY);
    const base = process.env.AI_BASE_URL ?? process.env.OPENAI_API_BASE;

    if (base !== undefined && base !== "") {
      this.endpointUrl = `${base.replace(/\/$/u, "")}/chat/completions`;
      const key = process.env.AI_API_KEY ?? process.env.OPENAI_API_KEY ?? "";
      this.apiKey = key === "" ? null : key;
      this.model = process.env.AI_MODEL ?? "free-groq-qwen";
    } else {
      const key = process.env.GROQ_API_KEY ?? "";
      this.apiKey = key === "" ? null : key;
      this.model = process.env.GROQ_MODEL ?? DEFAULT_MODEL;
      this.endpointUrl = process.env.GROQ_ENDPOINT_URL ?? DEFAULT_ENDPOINT;
    }

    if (this.apiKey === null) {
      this.logger.warn(
        "No AI API key configured (AI_API_KEY / OPENAI_API_KEY / GROQ_API_KEY); AI address extraction will be disabled",
      );
      return;
    }

    this.logger.log(
      `AI service initialized (model: ${this.model}, endpoint: ${this.endpointUrl})`,
    );
  }

  private parseExtraBody(raw: string | undefined): Record<string, unknown> {
    if (raw === undefined || raw.trim() === "") {
      return {};
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
    }
    this.logger.warn("AI_EXTRA_BODY is not a JSON object; ignoring it");
    return {};
  }

  async extractAddress(
    title: string,
    description?: string,
  ): Promise<AddressExtractionResult | null> {
    if (!this.isAvailable()) {
      this.logger.warn("AI model not initialized, skipping AI extraction");
      return null;
    }

    try {
      const textToAnalyze =
        description !== undefined && description !== ""
          ? `${title}. ${description}`
          : title;

      this.logger.log(
        `Extracting address using AI from: "${textToAnalyze.slice(0, 100)}..."`,
      );

      const text = await this.chat(this.buildExtractionPrompt(textToAnalyze), {
        maxTokens: 256,
        temperature: 0.1,
        json: true,
      });

      this.logger.debug(`AI raw response: ${text}`);

      return this.parseAiResponse(text, textToAnalyze, title, description);
    } catch (error) {
      if (error instanceof AiPausedError) {
        this.logger.debug(`Skipping AI address extraction: ${error.message}`);
        return null;
      }
      this.logger.error(
        `Error extracting address with AI: ${
          error instanceof Error ? error.message : "Unknown error"
        }`,
      );
      return null;
    }
  }

  private buildExtractionPrompt(text: string): string {
    return `
Analyze the following Polish rental property listing text and extract the street name and street number if present.

TEXT TO ANALYZE:
"${text}"

INSTRUCTIONS:
1. Look for Polish street addresses in the format:
   - "ul. [Street Name] [Number]" (ulica = street)
   - "al. [Street Name] [Number]" (aleja = avenue)  
   - "os. [Street Name] [Number]" (osiedle = housing estate)
   - "pl. [Street Name] [Number]" (plac = square)
   - "[Street Name] [Number]" (direct format)

2. Common patterns to look for:
   - "przy ul. Krakowska 15" → street: "ul. Krakowska", number: "15"
   - "ul. Floriańska 20/5" → street: "ul. Floriańska", number: "20/5"
   - "Mickiewicza 12A" → street: "Mickiewicza", number: "12A"
   - "na alei Solidarności 45" → street: "al. Solidarności", number: "45"

3. Ignore promotional text like:
   - "wynajmę mieszkanie"
   - "do wynajęcia"
   - "umeblowane"
   - "dostępne od"
   - "centrum miasta"

4. Return ONLY a JSON response in this exact format:
{
  "street": "extracted street name with prefix if present",
  "streetNumber": "extracted number (can include letters like 12A, 20/5)",
  "confidence": "high|medium|low",
  "found": true/false
}

5. If no clear street address OR estate name is found, return:
{
  "found": false,
  "confidence": "none"
}

RESPOND WITH ONLY THE JSON, NO OTHER TEXT:`;
  }

  private parseAiResponse(
    response: string,
    rawText: string,
    title: string,
    description?: string,
  ): AddressExtractionResult {
    try {
      const cleanResponse = response
        .replaceAll(/```json\s*/g, "")
        .replaceAll(/```\s*/g, "")
        .replace(/^[^{]*/, "")
        .replace(/[^}]*$/, "")
        .trim();

      this.logger.debug(`Cleaned AI response: ${cleanResponse}`);

      const parsed = JSON.parse(cleanResponse) as aiResponse;

      if (!parsed.found) {
        return {
          extractedFrom: "title",
          rawText,
          confidence: 0,
        };
      }

      let confidence = 0;
      switch (parsed.confidence?.toLowerCase()) {
        case "high": {
          confidence = 0.95;
          break;
        }
        case "medium": {
          confidence = 0.75;
          break;
        }
        case "low": {
          confidence = 0.55;
          break;
        }
        case undefined: {
          confidence = 0.5;
          break;
        }
        default: {
          confidence = 0.5;
        }
      }

      let extractedFrom: "title" | "description" | "both" = "title";
      if (
        description !== undefined &&
        description !== "" &&
        parsed.street !== undefined &&
        parsed.street !== ""
      ) {
        const inTitle = title
          .toLowerCase()
          .includes(parsed.street.toLowerCase());
        const inDescription = description
          .toLowerCase()
          .includes(parsed.street.toLowerCase());

        if (inTitle && inDescription) {
          extractedFrom = "both";
        } else if (inDescription) {
          extractedFrom = "description";
        }
      }

      let fullAddress = "";
      if (
        parsed.street !== undefined &&
        parsed.street !== "" &&
        parsed.streetNumber !== undefined &&
        parsed.streetNumber !== ""
      ) {
        fullAddress = `${parsed.street} ${parsed.streetNumber}`;
      } else if (parsed.street !== undefined && parsed.street !== "") {
        fullAddress = parsed.street;
      }

      if (parsed.estateName !== undefined && parsed.estateName !== "") {
        fullAddress =
          fullAddress === ""
            ? parsed.estateName
            : `${fullAddress}, ${parsed.estateName}`;
      }

      const result: AddressExtractionResult = {
        street: parsed.street ?? undefined,
        streetNumber: parsed.streetNumber ?? undefined,
        fullAddress: fullAddress === "" ? undefined : fullAddress,
        confidence,
        extractedFrom,
        rawText,
      };

      const extractionDetails: string[] = [];
      if (result.street !== undefined && result.street !== "") {
        extractionDetails.push(`street: ${result.street}`);
      }
      if (result.streetNumber !== undefined && result.streetNumber !== "") {
        extractionDetails.push(`number: ${result.streetNumber}`);
      }

      this.logger.log(
        `AI extracted (${extractionDetails.join(", ")}) → ${result.fullAddress ?? "N/A"} (confidence: ${String(confidence)})`,
      );

      return result;
    } catch (parseError) {
      this.logger.error(
        `Error parsing AI response: ${
          parseError instanceof Error ? parseError.message : "Unknown error"
        }`,
      );
      this.logger.debug(`Raw response that failed to parse: ${response}`);

      return {
        extractedFrom: "title",
        rawText,
        confidence: 0,
      };
    }
  }

  isAvailable(): boolean {
    return this.apiKey !== null;
  }

  async generateSummary(
    title: string,
    description: string,
  ): Promise<string | null> {
    if (!this.isAvailable()) {
      this.logger.warn("AI model not initialized, skipping summary generation");
      return null;
    }

    try {
      this.logger.log(
        `Generating summary using AI for: "${title.slice(0, 50)}..."`,
      );

      const summary = await this.chat(
        this.buildSummaryPrompt(title, description),
        { maxTokens: 600, temperature: 0.4 },
      );

      const limitedSummary =
        summary.length > 500 ? `${summary.slice(0, 497)}...` : summary;

      this.logger.log(
        `Generated summary (${String(limitedSummary.length)} chars): "${limitedSummary.slice(0, 100)}..."`,
      );

      return limitedSummary;
    } catch (error) {
      if (error instanceof AiPausedError) {
        this.logger.debug(`Skipping AI summary: ${error.message}`);
        return null;
      }
      this.logger.error(
        `Error generating summary with AI: ${
          error instanceof Error ? error.message : "Unknown error"
        }`,
      );
      return null;
    }
  }

  private buildSummaryPrompt(title: string, description: string): string {
    return `
Przeanalizuj poniższe ogłoszenie o wynajmie mieszkania i stwórz zwięzłe streszczenie w języku polskim.

TYTUŁ: "${title}"

OPIS: "${description}"

INSTRUKCJE:
1. Stwórz krótkie, zwięzłe streszczenie (maksymalnie 450 znaków)
2. Uwzględnij najważniejsze informacje: lokalizację, cenę, powierzchnię, liczbę pokoi
3. Dodaj kluczowe udogodnienia (winda, parking, umeblowane, zwierzęta)
4. Użyj naturalnego języka polskiego
5. Pomiń informacje kontaktowe i dane osobowe
6. Skoncentruj się na tym, co jest najważniejsze dla potencjalnego najemcy
7. Nie używaj niepotrzebnych ozdobników czy zachęt marketingowych

PRZYKŁAD DOBREGO STRESZCZENIA:
"Przestronne 3-pokojowe mieszkanie (65m²) w centrum Krakowa przy ul. Floriańskiej. Czynsz 3500 zł. Umeblowane, z windą, miejscem parkingowym. Blisko komunikacji miejskiej i galerii handlowej. Dostępne od zaraz."

ODPOWIEDZ TYLKO STRESZCZENIEM, BEZ DODATKOWEGO TEKSTU:`;
  }

  private async chat(prompt: string, options: ChatOptions): Promise<string> {
    if (this.apiKey === null) {
      throw new Error("AI client not initialized");
    }

    if (Date.now() < this.pausedUntil) {
      throw new AiPausedError(
        `AI paused after rate limiting for another ${String(Math.ceil((this.pausedUntil - Date.now()) / 1000))}s`,
      );
    }

    const maxAttempts = 3;
    let useJsonFormat = options.json === true;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const body: Record<string, unknown> = {
        ...this.extraBody,
        model: this.model,
        messages: [{ role: "user", content: prompt }],
        max_tokens: options.maxTokens,
        temperature: options.temperature,
      };
      if (useJsonFormat) {
        body.response_format = { type: "json_object" };
      }

      const response = await fetch(this.endpointUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });

      if (response.status === 429 || response.status === 503) {
        const retryAfter = Number.parseFloat(
          response.headers.get("retry-after") ?? "",
        );
        const delayMs = Number.isFinite(retryAfter)
          ? retryAfter * 1000
          : 2 ** attempt * 1000;

        if (delayMs > MAX_RETRY_WAIT_MS) {
          const pauseMs = Math.min(delayMs, MAX_PAUSE_MS);
          this.pausedUntil = Date.now() + pauseMs;
          this.logger.warn(
            `AI rate-limited (${String(response.status)}) for ${String(Math.round(delayMs / 1000))}s; pausing AI calls for ${String(Math.round(pauseMs / 1000))}s instead of waiting`,
          );
          throw new AiPausedError("AI rate limit, pausing");
        }

        this.logger.warn(
          `AI rate-limited (${String(response.status)}); retrying in ${String(delayMs)}ms (attempt ${String(attempt)}/${String(maxAttempts)})`,
        );

        if (attempt === maxAttempts) {
          throw new Error(
            `AI request failed with status ${String(response.status)}: ${await response.text()}`,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }

      if (!response.ok) {
        const errorText = await response.text();
        if (useJsonFormat && response.status === 400) {
          this.logger.warn(
            `AI rejected JSON mode (${String(response.status)}); retrying without response_format`,
          );
          useJsonFormat = false;
          continue;
        }
        throw new Error(
          `AI request failed with status ${String(response.status)}: ${errorText}`,
        );
      }

      const data = (await response.json()) as GroqChatCompletionResponse;
      const text = (data.choices?.[0]?.message?.content ?? "").trim();
      if (text === "") {
        throw new Error("AI returned an empty response");
      }
      return text;
    }

    throw new Error("AI request failed after retries");
  }

  getStatus(): { available: boolean; reason?: string } {
    if (this.apiKey === null) {
      return {
        available: false,
        reason:
          "No AI API key configured (AI_API_KEY / OPENAI_API_KEY / GROQ_API_KEY)",
      };
    }

    return { available: true };
  }
}
