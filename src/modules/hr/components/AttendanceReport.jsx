import { useState } from 'react';
import { hrClient } from '@/shared/api/hrClient';
import { toast } from '@/shared/components/Toast';
import { monthLabel, monthOf, pad, shiftMonth, todayYmd } from '@/modules/hr/lib/attendance';

const monthKey = ({ year, month }) => `${year}-${pad(month)}`;

/** Downloads a month's attendance as a PDF: one person with `employeeId`, everyone without it. */
export function ReportButton({ month, employeeId, className = 'btn-primary', children }) {
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      await hrClient.save(
        `/attendance/report.pdf?month=${monthKey(month)}${employeeId ? `&employeeId=${employeeId}` : ''}`,
        `Fatman_Attendance_${monthKey(month)}.pdf`
      );
      toast('Report downloaded');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className={className} onClick={download} disabled={busy}>
      {busy ? 'Making the PDF…' : children}
    </button>
  );
}

/** The whole team's month: pick it, press the button. */
export function MonthReport({ start }) {
  const now = monthOf(todayYmd());
  const [month, setMonth] = useState(start || now);

  return (
    <div className="page-card rise flex flex-wrap items-center justify-between gap-4">
      <div>
        <h3 className="section-h m-0">Complete attendance report</h3>
        <p className="mt-1 text-sm text-[var(--color-muted)]">All staff in one PDF: everyone’s totals, then each person day by day.</p>
      </div>
      <div className="page-head-actions">
        <div className="stepper">
          <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="Month before">
            ‹
          </button>
          <div className="stepper-label min-w-[160px]!" aria-live="polite">
            <b>{monthLabel(month)}</b>
          </div>
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            disabled={monthKey(month) >= monthKey(now)}
            className="disabled:opacity-25"
            aria-label="Next month"
          >
            ›
          </button>
        </div>
        <ReportButton month={month}>Download PDF</ReportButton>
      </div>
    </div>
  );
}
