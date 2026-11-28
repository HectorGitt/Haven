import { useState } from 'react';
import { Play, CheckCircle2, XCircle, FlaskConical } from 'lucide-react';
import { BENCHMARK_CASES } from '../data/testCases';
import { addDaysIso, formatIsoDate, normalizeCropName } from '../engine/safetyMath';
import { parseSprayEntryHybrid } from '../services/hybridAi';
import type { BenchmarkResult, ProductEntry } from '../types';
import { RouteBadge } from './RouteBadge';

interface Props {
  products: ProductEntry[];
}

export function TestHarness({ products }: Props) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<BenchmarkResult[]>([]);

  async function runBenchmark() {
    setRunning(true);
    setResults([]);
    setProgress(0);

    const today = new Date();
    const todayIso = formatIsoDate(today);
    const collected: BenchmarkResult[] = [];

    for (let i = 0; i < BENCHMARK_CASES.length; i++) {
      const tc = BENCHMARK_CASES[i];
      const expectedDate = addDaysIso(todayIso, tc.expectedDateOffsetDays);
      const parsed = await parseSprayEntryHybrid(tc.input, products, { today });

      const productMatch = parsed.matchedProductId === tc.expectedProductId;
      const cropMatch = normalizeCropName(parsed.crop) === normalizeCropName(tc.expectedCrop);
      const plotMatch =
        parsed.plot.trim().toLowerCase().includes(tc.expectedPlot.toLowerCase()) ||
        tc.expectedPlot.toLowerCase().includes(parsed.plot.trim().toLowerCase());
      const dateMatch = parsed.sprayDate === expectedDate;

      const passed = productMatch && cropMatch && dateMatch;

      collected.push({
        caseId: tc.id,
        regionTag: tc.regionTag,
        input: tc.input,
        difficulty: tc.difficulty,
        passed,
        productMatch,
        cropMatch,
        plotMatch,
        dateMatch,
        parsed,
        expectedDate,
      });

      setResults([...collected]);
      setProgress(i + 1);
    }

    setRunning(false);
  }

  const passedCount = results.filter((r) => r.passed).length;
  const accuracy = results.length > 0 ? Math.round((passedCount / results.length) * 100) : 0;
  const avgLatency =
    results.length > 0
      ? Math.round(results.reduce((sum, r) => sum + r.parsed.telemetry.latencyMs, 0) / results.length)
      : 0;

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <FlaskConical size={18} /> Extraction benchmark
          </h2>
          <p className="card-sub">
            {BENCHMARK_CASES.length} real-style field notes from five regions: typos, local brand
            names, Spanish and Pidgin, relative dates and mixed tank notes. Each run goes through
            the same hybrid path as the app.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={running}
          onClick={() => void runBenchmark()}
        >
          <Play size={15} />
          {running ? `Running ${progress}/${BENCHMARK_CASES.length}…` : 'Run benchmark'}
        </button>
      </div>

      {(running || results.length > 0) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
          <div className="progress" aria-hidden="true">
            <div style={{ width: `${(progress / BENCHMARK_CASES.length) * 100}%` }} />
          </div>
          <div className="stat-grid">
            <div className="stat">
              <span>Pass rate</span>
              <strong className={accuracy >= 80 ? 'text-safe' : 'text-wait'}>{accuracy}%</strong>
              <small>
                {passedCount} of {results.length} notes fully correct
              </small>
            </div>
            <div className="stat">
              <span>Product found</span>
              <strong>
                {results.filter((r) => r.productMatch).length}/{results.length}
              </strong>
            </div>
            <div className="stat">
              <span>Date right</span>
              <strong>
                {results.filter((r) => r.dateMatch).length}/{results.length}
              </strong>
            </div>
            <div className="stat">
              <span>Average time</span>
              <strong>{avgLatency} ms</strong>
            </div>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>#</th>
              <th>Field note</th>
              <th>Extracted</th>
              <th>Engine</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {BENCHMARK_CASES.map((tc) => {
              const res = results.find((r) => r.caseId === tc.id);
              return (
                <tr key={tc.id}>
                  <td className="muted">{tc.id}</td>
                  <td>
                    <span className="bench-note">“{tc.input}”</span>
                    <span className="sub">
                      {tc.regionTag} · {tc.difficulty.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td>
                    {res ? (
                      <div className="bench-cell">
                        <span className={res.productMatch ? 'ok' : 'bad'}>
                          {res.parsed.matchedProductId ?? 'no product'}
                        </span>
                        <span className={res.cropMatch ? 'ok' : 'bad'}>{res.parsed.crop}</span>
                        <span className={res.plotMatch ? 'ok' : 'warn'}>{res.parsed.plot}</span>
                        <span className={res.dateMatch ? 'ok' : 'bad'}>{res.parsed.sprayDate}</span>
                      </div>
                    ) : (
                      <span className="muted small">Not run</span>
                    )}
                  </td>
                  <td>
                    {res ? (
                      <RouteBadge
                        route={res.parsed.telemetry.route}
                        latencyMs={res.parsed.telemetry.latencyMs}
                        compact
                      />
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                  <td>
                    {res ? (
                      res.passed ? (
                        <span className="result-pass">
                          <CheckCircle2 size={16} /> Pass
                        </span>
                      ) : (
                        <span className="result-fail">
                          <XCircle size={16} /> Miss
                        </span>
                      )
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
