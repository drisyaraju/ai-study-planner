import { useState } from "react";
import { apiPost, apiPut } from "./services/api";
import { Card, ErrorAlert } from "./components/ui";
import { WEEKDAYS } from "./utils/date";

function tomorrowStr() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString("en-CA");
}

export default function Onboarding({ onDone, onSkip }) {
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [examName, setExamName] = useState("");
  const [examDate, setExamDate] = useState(tomorrowStr());
  const [examEndDate, setExamEndDate] = useState("");
  const [subjects, setSubjects] = useState([
    { name: "", difficulty: 3, hours_per_day: 1 },
  ]);
  const [availability, setAvailability] = useState(Array(7).fill(3));

  const setSubject = (index, key, value) => setSubjects((rows) =>
    rows.map((row, i) => (i === index ? { ...row, [key]: value } : row))
  );

  const saveExam = async () => {
    setError("");
    const cleanSubjects = subjects
      .filter((s) => s.name.trim())
      .map((s) => ({
        name: s.name.trim(),
        difficulty: Number(s.difficulty),
        hours_per_day: Number(s.hours_per_day),
      }));
    if (!examName.trim()) { setError("Add a name for your exam."); return; }
    if (!examDate) { setError("Choose the exam date."); return; }
    if (examEndDate && examEndDate < examDate) {
      setError("The last exam date must be on or after the first exam date.");
      return;
    }
    setBusy(true);
    try {
      await apiPost("/exams", {
        name: examName.trim(), date: examDate, end_date: examEndDate || examDate,
        revision_buffer: 2, subjects: cleanSubjects,
      });
      setStep(1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveAvailability = async () => {
    setError("");
    setBusy(true);
    try {
      const payload = {};
      availability.forEach((hours, day) => { payload[String(day)] = Number(hours); });
      await apiPut("/availability", { availability: payload });
      setStep(2);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const generatePlan = async () => {
    setError("");
    setBusy(true);
    try {
      await apiPost("/plan/generate", { mood: "normal" });
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={`Set up your planner · step ${step + 1} of 3`} style={{ maxWidth: 680 }}>
      <ErrorAlert message={error} />
      <p className="small muted" style={{ marginTop: 0 }}>
        A few quick steps and AdaptiveStudy will build your study plan.
      </p>

      {step === 0 && (
        <>
          <div>
            <div className="field-label">Exam name</div>
            <input style={{ width: "100%" }} value={examName} onChange={(e) => setExamName(e.target.value)} placeholder="e.g. Finals" />
          </div>
          <div className="grid grid-2" style={{ gap: 12, marginTop: 12 }}>
            <div>
              <div className="field-label">Exam starts</div>
              <input style={{ width: "100%" }} type="date" value={examDate} min={tomorrowStr()} onChange={(e) => setExamDate(e.target.value)} />
            </div>
            <div>
              <div className="field-label">Exam ends (optional)</div>
              <input style={{ width: "100%" }} type="date" value={examEndDate} min={examDate || tomorrowStr()} onChange={(e) => setExamEndDate(e.target.value)} />
            </div>
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>
            For final exams, set the first and the last exam day. Leave “Exam ends” empty for a one-day exam.
          </div>
          <div className="field-label" style={{ marginTop: 14 }}>Subjects</div>
          {subjects.map((subject, index) => (
            <div key={index} className="row" style={{ gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
              <input style={{ flex: 2, minWidth: 140 }} value={subject.name} onChange={(e) => setSubject(index, "name", e.target.value)} placeholder="Subject name" />
              <select value={subject.difficulty} onChange={(e) => setSubject(index, "difficulty", e.target.value)} style={{ flex: 1, minWidth: 110 }} aria-label="Difficulty">
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Difficulty {n}</option>)}
              </select>
              <input style={{ width: 110 }} type="number" min={0.25} max={8} step={0.25} value={subject.hours_per_day} onChange={(e) => setSubject(index, "hours_per_day", e.target.value)} aria-label="Hours per day" />
              {subjects.length > 1 && (
                <button className="btn-ghost btn-sm" onClick={() => setSubjects((rows) => rows.filter((_, i) => i !== index))}>Remove</button>
              )}
            </div>
          ))}
          <button className="btn-ghost btn-sm" onClick={() => setSubjects((rows) => [...rows, { name: "", difficulty: 3, hours_per_day: 1 }])}>
            + Add subject
          </button>
          <div className="row" style={{ marginTop: 18 }}>
            <button className="btn-ghost" style={{ flex: 1 }} onClick={onSkip} disabled={busy}>Skip</button>
            <button className="btn" style={{ flex: 2 }} onClick={saveExam} disabled={busy}>
              {busy ? "Saving..." : "Next: study hours"}
            </button>
          </div>
        </>
      )}

      {step === 1 && (
        <>
          <div className="field-label">How many free hours can you study on each day?</div>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))", gap: 8 }}>
            {WEEKDAYS.map((day, index) => (
              <div key={day}>
                <div className="small muted" style={{ marginBottom: 4 }}>{day}</div>
                <input
                  style={{ width: "100%" }}
                  type="number" min={0} max={16} step={0.5}
                  value={availability[index]}
                  onChange={(e) => setAvailability((prev) => prev.map((h, i) => (i === index ? e.target.value : h)))}
                  aria-label={`${day} study hours`}
                />
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: 18 }}>
            <button className="btn-ghost" style={{ flex: 1 }} onClick={() => setStep(0)} disabled={busy}>Back</button>
            <button className="btn" style={{ flex: 2 }} onClick={saveAvailability} disabled={busy}>
              {busy ? "Saving..." : "Next: build my plan"}
            </button>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <p className="small" style={{ marginTop: 0 }}>
            Everything is ready. AdaptiveStudy will spread your subjects across the days before your last exam day.
          </p>
          <div className="row" style={{ marginTop: 18 }}>
            <button className="btn-ghost" style={{ flex: 1 }} onClick={() => setStep(1)} disabled={busy}>Back</button>
            <button className="btn" style={{ flex: 2 }} onClick={generatePlan} disabled={busy}>
              {busy ? "Building..." : "Generate my plan"}
            </button>
          </div>
        </>
      )}
    </Card>
  );
}
