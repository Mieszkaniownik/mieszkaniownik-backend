import {
  backlogAllowance,
  MAX_QUEUE_BACKLOG,
  offerJobId,
  queuedJobs,
} from "./queue-backpressure";

describe("offerJobId", () => {
  it("is the same for the same listing, whatever tracking parameters it carries", () => {
    const a = offerJobId("https://www.olx.pl/d/oferta/x-CID3-IDabc.html?search_reason=search%7Corganic&x=1");
    const b = offerJobId("https://www.olx.pl/d/oferta/x-CID3-IDabc.html?search_reason=other");
    const c = offerJobId("https://www.olx.pl/d/oferta/x-CID3-IDabc.html");

    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it("differs between listings and is safe as a BullMQ id (no colons)", () => {
    const a = offerJobId("https://www.olx.pl/d/oferta/one.html");
    const b = offerJobId("https://www.olx.pl/d/oferta/two.html");

    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{40}$/);
  });

  it("hashes text that is not a URL instead of throwing", () => {
    expect(offerJobId("not a url")).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe("backlogAllowance", () => {
  it("shrinks as the queue fills and never goes negative", () => {
    expect(backlogAllowance(0)).toBe(MAX_QUEUE_BACKLOG);
    expect(backlogAllowance(1500, 2000)).toBe(500);
    expect(backlogAllowance(2500, 2000)).toBe(0);
  });
});

describe("queuedJobs", () => {
  it("adds up the jobs that are waiting to run", async () => {
    const queue = {
      getJobCounts: jest
        .fn()
        .mockResolvedValue({ waiting: 3, prioritized: 10, delayed: 2, paused: 0 }),
    };

    await expect(queuedJobs(queue as never)).resolves.toBe(15);
    expect(queue.getJobCounts).toHaveBeenCalledWith(
      "waiting",
      "prioritized",
      "delayed",
      "paused",
    );
  });
});
