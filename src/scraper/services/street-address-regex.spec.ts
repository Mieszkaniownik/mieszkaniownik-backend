import { extractStreetAddress } from "./street-address-regex";

describe("extractStreetAddress", () => {
  it.each([
    ["Mieszkanie przy ul. Krakowska 15, 2 pokoje", "ul. Krakowska", "15"],
    ["Wynajmę mieszkanie ul. Floriańska 20/5", "ul. Floriańska", "20/5"],
    ["Do wynajęcia, al. Jana Pawła II 5A", "al. Jana Pawła II", "5A"],
    ["Osiedle Piastowskie 12", "os. Piastowskie", "12"],
    ["Mieszkanie ul. 3 Maja 10 blisko centrum", "ul. 3 Maja", "10"],
  ])("finds the address in %s", (title, street, number) => {
    const result = extractStreetAddress(title);
    expect(result?.street).toBe(street);
    expect(result?.streetNumber).toBe(number);
    expect(result?.fullAddress).toBe(`${street} ${number}`);
    expect(result?.confidence).toBeGreaterThan(0.8);
  });

  it("looks in the description when the title has no address", () => {
    const result = extractStreetAddress(
      "Przytulne 2 pokoje",
      "Mieszkanie znajduje się przy ul. Długa 7/3, blisko parku.",
    );
    expect(result?.street).toBe("ul. Długa");
    expect(result?.streetNumber).toBe("7/3");
    expect(result?.extractedFrom).toBe("description");
  });

  it("does not treat areas, prices or rooms as street numbers", () => {
    expect(extractStreetAddress("Mieszkanie 45 m2, 2 pokoje, 3500 zł")).toBeNull();
    expect(extractStreetAddress("Mieszkanie ul. Polna 2 pokoje")).toBeNull();
    expect(extractStreetAddress("Mickiewicza 12 do wynajęcia")).toBeNull();
  });

  it("returns null when there is no address", () => {
    expect(extractStreetAddress("Mieszkanie w centrum", "Ładne, jasne.")).toBeNull();
  });
});
