import { expect, it } from "vitest";
import { DocumentResources } from "./session";

it("releases every owned PDF, retaining only failed cleanup for retry", async () => {
  const calls = [0, 0, 0];
  const owner = new DocumentResources();
  const documents = calls.map((_, index) =>
    owner.own({
      loadingTask: {
        async destroy() {
          calls[index]++;
          if (index === 1 && calls[index] === 1)
            throw new Error("Worker cleanup failed");
        },
      },
    }),
  );
  await owner.release(documents[0]);
  await expect(owner.dispose()).rejects.toThrow("Retry closing");
  expect(calls).toEqual([1, 1, 1]);
  await owner.dispose();
  await owner.dispose();
  expect(calls).toEqual([1, 2, 1]);
});
