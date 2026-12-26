import { Card, EmptyState, SectionTitle } from "@/components/ui";
import type { Usage } from "@/lib/usage";
import { readInZone } from "@/lib/time";

const readDay = (day: string, pattern: string) => readInZone(new Date(`${day}T12:00:00Z`), pattern);

/** The super admin's "Statistik": how many use the app, what they do in it, and each team. Totals, never names. */
export function UsageTab({ usage }: { usage: Usage }) {
  if (usage.people === 0) return <EmptyState icon="📈">Ingen spillere endnu. Tallene kommer, når nogen er på et hold.</EmptyState>;
  const of = `af ${usage.people}`;
  return (
    <div className="space-y-6">
      <section aria-label="Hvor mange bruger appen">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Figure label="Inde i dag" value={usage.today} of={of} />
          <Figure label="Seneste 7 dage" value={usage.week} of={of} />
          <Figure label="Seneste 30 dage" value={usage.month} of={of} />
          <Figure label="Har slået push til" value={usage.push} of={of} />
        </dl>
      </section>

      <section>
        <SectionTitle>Inde pr. dag</SectionTitle>
        <Card>
          <DayBars days={usage.days} />
          <p className="mt-3 text-xs text-slate-500">
            {usage.since ? `Talt siden ${readDay(usage.since, "d. MMMM yyyy")}.` : "Ingen har åbnet appen, siden tællingen begyndte."} Hver
            person tæller én gang om dagen.
          </p>
        </Card>
      </section>

      <section>
        <SectionTitle>Hvad der bliver brugt</SectionTitle>
        <Card padded={false}>
          <table className="w-full text-sm">
            <caption className="sr-only">Hvad der er lavet de seneste 7 dage, af hvor mange, og de 7 dage før</caption>
            <Head columns={["7 dage", "Personer", "7 før"]} first="Hvad" />
            <tbody className="divide-y divide-slate-100">
              {usage.activity.map((row) => (
                <tr key={row.kind}>
                  <RowName>{row.label}</RowName>
                  <Num strong>{row.count}</Num>
                  <Num>{row.people}</Num>
                  <Num>{row.before}</Num>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section>
        <SectionTitle>Pr. hold</SectionTitle>
        <Card padded={false}>
          <table className="w-full text-sm">
            <caption className="sr-only">Spillere på hvert hold, hvor mange der har været inde, og hvor mange der får push</caption>
            <Head columns={["Spillere", "7 dage", "30 dage", "Push"]} first="Hold" />
            <tbody className="divide-y divide-slate-100">
              {usage.teams.map((team) => (
                <tr key={team.id}>
                  <RowName>{team.name}</RowName>
                  <Num>{team.members}</Num>
                  <Num strong>{team.week}</Num>
                  <Num>{team.month}</Num>
                  <Num>{team.push}</Num>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <p className="mt-2 text-xs text-slate-500">Testholdet er ikke talt med nogen steder.</p>
      </section>
    </div>
  );
}

function Figure({ label, value, of }: { label: string; value: number; of: string }) {
  return (
    <Card padded={false} className="px-4 py-3">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1">
        <span className="font-score text-3xl font-semibold text-slate-900">{value}</span>{" "}
        <span className="text-sm text-slate-500">{of}</span>
      </dd>
    </Card>
  );
}

/** One bar a day, its number on top, so nothing has to be hovered to be read. */
function DayBars({ days }: { days: Usage["days"] }) {
  const most = Math.max(1, ...days.map((d) => d.active));
  return (
    <ol className="flex gap-1 sm:gap-2">
      {days.map(({ day, active }) => (
        <li key={day} aria-label={`${readDay(day, "EEEE d. MMMM")}: ${active}`} className="flex min-w-0 flex-1 flex-col items-center text-[11px] text-slate-500">
          <div aria-hidden className="flex h-32 w-full flex-col items-center justify-end border-b border-slate-200">
            <span className="font-score text-slate-700">{active}</span>
            {active > 0 && (
              <span className="w-full max-w-6 rounded-t bg-[var(--accent)]" style={{ height: `${(active / most) * 80}%` }} />
            )}
          </div>
          <span aria-hidden className="mt-1">{readDay(day, "EEEEE")}</span>
          <span aria-hidden className="font-score">{readDay(day, "d")}</span>
        </li>
      ))}
    </ol>
  );
}

function Head({ first, columns }: { first: string; columns: string[] }) {
  return (
    <thead>
      <tr className="border-b border-slate-200 text-xs text-slate-500">
        <th scope="col" className="py-2 pr-2 pl-4 text-left font-medium">
          {first}
        </th>
        {columns.map((column) => (
          <th key={column} scope="col" className="px-2 py-2 text-right font-medium whitespace-nowrap last:pr-4">
            {column}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function RowName({ children }: { children: React.ReactNode }) {
  return (
    <th scope="row" className="py-2.5 pr-2 pl-4 text-left font-medium">
      {children}
    </th>
  );
}

function Num({ children, strong = false }: { children: React.ReactNode; strong?: boolean }) {
  return <td className={`font-score px-2 py-2.5 text-right last:pr-4 ${strong ? "font-semibold text-slate-900" : "text-slate-500"}`}>{children}</td>;
}
