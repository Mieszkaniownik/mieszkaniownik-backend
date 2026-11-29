export interface OtodomOfferData {
  url: string;
  title: string;
  price: number;
  city: string;
  adId: string | null;
  description: string | null;
  district: string | null;
  street: string | null;
  footage: number | null;
  rooms: number | null;
  floor: number | null;
  images: string[];
  createdAt: Date | null;
  views: number;
  source: "json-ld" | "embedded" | "meta";
}
