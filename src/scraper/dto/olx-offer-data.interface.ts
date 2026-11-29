export interface OlxOfferData {
  url: string;
  title: string;
  price: number;
  city: string;
  adId: string | null;
  description: string | null;
  district: string | null;
  footage: number | null;
  rooms: number | null;
  rentAdditional: number | null;
  furniture: boolean | null;
  latitude: number | null;
  longitude: number | null;
  images: string[];
  createdAt: Date | null;
  views: number;
  source: "state" | "json-ld" | "meta";
}
