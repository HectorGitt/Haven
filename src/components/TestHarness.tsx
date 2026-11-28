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
      <div className="card-header">
        <div>
          <h2>
            <FlaskConical size={18} className="inline-icon" /> Global 25-Entry Hybrid AI Accuracy Benchmark
          </h2>
          <p className="muted">
            Tests real-world grower logs across North America, Europe, Latin America, South Asia, and West Africa (hurried field typos, global &amp; regional trade names, relative dates, and complex multi-spray Cloud Escalation cases).
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={running}
          onClick={() => void runBenchmark()}
        >
          <Play size={15} />
          {running
            ? `Running (${progress}/${BENCHMARK_CASES.length})...`
            : `Run All ${BENCHMARK_CASES.length} Global Tests`}
        </button>
      </div>

      {results.length > 0 && (
        <div className="benchmark-stats">
          <div className="stat-box">
            <span className="metric-label">Extraction Pass Rate</span>
            <strong className={accuracy >= 80 ? 'text-green' : 'text-amber'}>
              {passedCount}/{results.length} ({accuracy}%)
            </strong>
          </div>
          <div className="stat-box">
            <span className="metric-label">Avg Latency</span>
            <strong>{avgLatency} ms</strong>
          </div>
          <div className="stat-box">
            <span className="metric-label">Product Match</span>
            <strong>{results.filter((r) => r.productMatch).length}/{results.length}</strong>
          </div>
          <div className="stat-box">
            <span className="metric-label">Date Match</span>
            <strong>{results.filter((r) => r.dateMatch).length}/{results.length}</strong>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Region / Category</th>
              <th>Grower Field Note</th>
              <th>Extracted (Product / Crop / Plot / Date)</th>
              <th>Route</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {BENCHMARK_CASES.map((tc) => {
              const res = results.find((r) => r.caseId === tc.id);
              return (
                <tr key={tc.id}>
                  <td>{tc.id}</td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                      <span className="diff-tag">{tc.regionTag}</span>
                      <span className="muted-sm">{tc.difficulty.replace('_', ' ')}</span>
                    </div>
                  </td>
                  <td className="entry-cell">{tc.input}</td>
                  <td>
                    {res ? (
                      <div className="extracted-cell">
                        <span className={res.productMatch ? 'ok' : 'bad'}>
                          Prod: {res.parsed.matchedProductId ?? 'null'}
                        </span>
                        <span className={res.cropMatch ? 'ok' : 'bad'}>
                          Crop: {res.parsed.crop}
                        </span>
                        <span className={res.plotMatch ? 'ok' : 'warn'}>
                          Plot: {res.parsed.plot}
                        </span>
                        <span className={res.dateMatch ? 'ok' : 'bad'}>
                          Date: {res.parsed.sprayDate}
                        </span>
                      </div>
                    ) : (
                      <span className="muted-sm">Not run yet</span>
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
                      '—'
                    )}
                  </td>
                  <td>
                    {res ? (
                      res.passed ? (
                        <span className="pass-icon">
                          <CheckCircle2 size={16} /> Pass
                        </span>
                      ) : (
                        <span className="fail-icon">
                          <XCircle size={16} /> Check
                        </span>
                      )
                    ) : (
                      '—'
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
