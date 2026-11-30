import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useClasses } from "@/hooks/results/usePapers";
import { useSchoolSummary } from "@/hooks/results/useResultsReads";
import { fetchTopStudents, useAwardPlaces, useTopStudents, type AwardLevel, type TopStudentFilter } from "@/hooks/results/usePhase47";
import { CLASS_ORDER, OLYMPIAD_NAMES, type OlympiadCode } from "@/lib/results/paperRules";
import { formatReg } from "@/lib/results/regNumber";
import { csvCell, downloadCsv } from "@/lib/results/rankingsCsv";

const selectClass =
  "h-11 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const LEVELS: Record<AwardLevel, string> = { national: "All-India", state: "State", district: "District", school: "School" };
const OLYMPIADS = Object.keys(OLYMPIAD_NAMES) as OlympiadCode[];
const PAGE = 100;
const CSV_LIMIT = 20000;
type Show = "all" | "top_n" | "top_percent";

/** Ranked students at any level, filtered by place, class, olympiad, top N / top % and a minimum score. */
export function TopStudents({ projectId }: { projectId: string }) {
  const { data: classes } = useClasses();
  const { data: places } = useAwardPlaces(projectId);
  const { data: schools } = useSchoolSummary(projectId);
  const [level, setLevel] = useState<AwardLevel>("national");
  const [scope, setScope] = useState("");
  const [classCode, setClassCode] = useState("");
  const [olympiad, setOlympiad] = useState("");
  const [show, setShow] = useState<Show>("top_n");
  const [amount, setAmount] = useState("10");
  const [minPct, setMinPct] = useState("");
  const [page, setPage] = useState(0);
  const [saving, setSaving] = useState(false);
  const className = (c: string) => classes?.find((x) => x.code === c)?.display_name ?? `Class ${c}`;

  const num = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));
  const filter: TopStudentFilter = useMemo(() => ({
    level, scope: level === "national" ? null : scope || null, classCode: classCode || null, olympiad: olympiad || null,
    topN: show === "top_n" ? num(amount) : null, topPercent: show === "top_percent" ? num(amount) : null, minPercentage: num(minPct),
  }), [level, scope, classCode, olympiad, show, amount, minPct]);
  const { data, isLoading, isError } = useTopStudents(projectId, filter, page, PAGE);
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const reset = () => setPage(0);

  const placeOptions = level === "state" || level === "district"
    ? (places ?? []).filter((p) => p.level === level).map((p) => ({ value: p.scope, label: `${p.label} (${p.students})` }))
    : level === "school"
      ? (schools ?? []).filter((s) => Number(s.evaluated) > 0).map((s) => ({ value: s.school_id, label: s.school_name ?? "Unnamed school" }))
      : [];

  const saveCsv = async () => {
    setSaving(true);
    try {
      const rows = [];
      for (let off = 0; off < Math.min(total, CSV_LIMIT); off += 1000) rows.push(...(await fetchTopStudents(projectId, filter, off, 1000)).rows);
      const head = ["Rank", "Group size", "Name", "Registration no.", "Class", "Olympiad", "School", "District", "State", "Score %", "Award"];
      const lines = [head.join(","), ...rows.map((r) => [r.rank, r.groupSize, r.name, formatReg(r.regNumber), className(r.classCode),
        OLYMPIAD_NAMES[r.olympiad as OlympiadCode] ?? r.olympiad, r.schoolName, r.districtName, r.stateName, r.percentage, r.awards].map(csvCell).join(","))];
      downloadCsv(`Top students - ${LEVELS[level]}.csv`, lines.join("\n"));
      toast.success(`${rows.length} students saved${total > CSV_LIMIT ? ` (the first ${CSV_LIMIT})` : ""}.`);
    } catch (e) { toast.error((e as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <p className="text-base">See who ranks where at any level. Ranks are within each class and olympiad, at the level you choose.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div><Label htmlFor="t-level" className="text-sm">Level</Label>
          <select id="t-level" className={selectClass} value={level} onChange={(e) => { setLevel(e.target.value as AwardLevel); setScope(""); reset(); }}>
            {Object.entries(LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        {level !== "national" && (
          <div><Label htmlFor="t-place" className="text-sm">{LEVELS[level]}</Label>
            <select id="t-place" className={selectClass} value={scope} onChange={(e) => { setScope(e.target.value); reset(); }}>
              <option value="">Every {LEVELS[level].toLowerCase()} (ranked within each)</option>
              {placeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select></div>
        )}
        <div><Label htmlFor="t-class" className="text-sm">Class</Label>
          <select id="t-class" className={selectClass} value={classCode} onChange={(e) => { setClassCode(e.target.value); reset(); }}>
            <option value="">Every class</option>{CLASS_ORDER.map((c) => <option key={c} value={c}>{className(c)}</option>)}
          </select></div>
        <div><Label htmlFor="t-oly" className="text-sm">Olympiad</Label>
          <select id="t-oly" className={selectClass} value={olympiad} onChange={(e) => { setOlympiad(e.target.value); reset(); }}>
            <option value="">Every olympiad</option>{OLYMPIADS.map((o) => <option key={o} value={o}>{OLYMPIAD_NAMES[o]}</option>)}
          </select></div>
        <div><Label htmlFor="t-show" className="text-sm">Show</Label>
          <select id="t-show" className={selectClass} value={show} onChange={(e) => { setShow(e.target.value as Show); reset(); }}>
            <option value="top_n">Top N in each group</option><option value="top_percent">Top % of each group</option><option value="all">Everyone</option>
          </select></div>
        {show !== "all" && (
          <div><Label htmlFor="t-amount" className="text-sm">{show === "top_n" ? "How many" : "Top what %"}</Label>
            <Input id="t-amount" type="number" min={1} className="h-11 text-base" value={amount} onChange={(e) => { setAmount(e.target.value); reset(); }} /></div>
        )}
        <div><Label htmlFor="t-min" className="text-sm">Scoring at least % (optional)</Label>
          <Input id="t-min" type="number" min={0} max={100} className="h-11 text-base" value={minPct} onChange={(e) => { setMinPct(e.target.value); reset(); }} placeholder="any" /></div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">{isLoading ? "Loading…" : `${total.toLocaleString("en-IN")} students`}</p>
        <Button variant="outline" className="min-h-11" disabled={saving || total === 0} onClick={() => void saveCsv()}>
          <Download className="mr-2 h-4 w-4" aria-hidden="true" />{saving ? "Preparing…" : "Download this list (CSV)"}
        </Button>
      </div>

      {isLoading ? <Skeleton className="h-40 w-full" /> : isError ? (
        <Card><CardContent className="py-8 text-base">We could not load the list. Please refresh.</CardContent></Card>
      ) : total === 0 ? (
        <Card><CardContent className="py-8 text-base">No students match these filters.</CardContent></Card>
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader><TableRow>{["Rank", "Name", "Registration no.", "Class", "Olympiad", "School", "District", "Score", "Award"].map((h) => <TableHead key={h} className="text-sm">{h}</TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {data!.rows.map((r) => (
                  <TableRow key={r.enrollmentId}>
                    <TableCell className="whitespace-nowrap text-base tabular-nums">{r.rank} <span className="text-sm text-muted-foreground">of {r.groupSize}</span></TableCell>
                    <TableCell className="text-base">{r.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-base">{formatReg(r.regNumber)}</TableCell>
                    <TableCell className="text-base">{className(r.classCode)}</TableCell>
                    <TableCell className="text-base">{OLYMPIAD_NAMES[r.olympiad as OlympiadCode] ?? r.olympiad}</TableCell>
                    <TableCell className="text-base">{r.schoolName}</TableCell>
                    <TableCell className="text-base">{r.districtName}</TableCell>
                    <TableCell className="text-right text-base tabular-nums">{r.percentage}%</TableCell>
                    <TableCell className="text-base">{r.awards ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {pages > 1 && (
            <div className="flex items-center justify-between">
              <Button variant="outline" className="min-h-11" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
              <span className="text-base">Page {page + 1} of {pages}</span>
              <Button variant="outline" className="min-h-11" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
