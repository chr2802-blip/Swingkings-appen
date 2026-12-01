import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";

/**
 * The lint rule that keeps team-scoped models behind `teamDb`, asked of a line as it would
 * be written in each kind of file it covers. `eslint.config.mjs` reads the models from the
 * schema; this holds where it applies.
 */
const eslint = new ESLint({ cwd: process.cwd() });

async function errors(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result!.messages.filter((m) => m.ruleId === "no-restricted-syntax").map((m) => m.message);
}

const reading = `import { prisma } from "@/lib/prisma";\nexport async function x(id: string) {\n  return prisma.task.findFirst({ where: { id } });\n}\n`;
const assignees = `import { prisma } from "@/lib/prisma";\nexport async function x(taskId: string) {\n  return prisma.taskAssignee.findMany({ where: { taskId } });\n}\n`;

describe("the teamDb lint rule", () => {
  it("rejects prisma.<team model> in an action, a page and a component", async () => {
    for (const file of ["src/app/actions/example.ts", "src/app/(app)/example/page.tsx", "src/components/example.tsx"]) {
      expect(await errors(reading, file), file).toEqual([expect.stringMatching(/^Read team-scoped models through teamDb/)]);
      expect(await errors(assignees, file), file).toEqual([expect.stringMatching(/^These carry no teamId/)]);
    }
  }, 30_000);

  it("lets a line through that says why it crosses teams", async () => {
    const said = reading.replace("  return prisma", "  // eslint-disable-next-line no-restricted-syntax -- the club's, on purpose\n  return prisma");
    expect(await errors(said, "src/app/actions/example.ts")).toEqual([]);
  }, 30_000);
});
