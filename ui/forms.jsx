import React, { useState } from "react";
export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Form({ submit, children, label, disabled = false }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      {children}
      <button className="primary" disabled={disabled}>
        {label}
      </button>
    </form>
  );
}
export function Btn({ children, onClick, ...props }) {
  return (
    <button type="button" onClick={onClick} {...props}>
      {children}
    </button>
  );
}
export function Input({ label, name, ...props }) {
  return (
    <Field label={label}>
      <input name={name} {...props} />
    </Field>
  );
}
export function Area({ label, name, ...props }) {
  return (
    <Field label={label}>
      <textarea name={name} rows="3" {...props} />
    </Field>
  );
}
export const last = (a) => a.versions.at(-1);
export function EvidenceSelect({ items, ...props }) {
  return (
    <select {...props} required>
      <option value="">Choose a confirmed passage</option>
      {items
        .filter((e) => e.status === "Current")
        .map((e) => (
          <option key={e.id} value={e.id}>
            {e.label}
          </option>
        ))}
    </select>
  );
}
function coerce(v, type) {
  if (type === "number") return v.trim() !== "" ? Number(v) : "";
  if (type === "boolean")
    return v === "true" ? true : v === "false" ? false : v;
  return v;
}
export function CriterionForm({ room, send }) {
  const [type, T] = useState("number"),
    [existing, X] = useState("");
  const criterion = room.criteria.find((c) => c.id === existing),
    kind = criterion?.type || type;
  return (
    <Form
      label={existing ? "Confirm additional source" : "Confirm criterion"}
      submit={(d) => {
        const b = {
          value: coerce(d.value, kind),
          unit: kind === "number" ? d.unit : kind,
          evidence: d.source,
        };
        return existing
          ? send("bound", {
              criterion: existing,
              bound: b,
              replace: d.replace === "on",
            })
          : send("criterion", {
              ...d,
              type,
              scope: d.scope,
              period: d.period,
              bounds: [b],
            });
      }}
    >
      <Field label="Measure">
        <select value={existing} onChange={(e) => X(e.target.value)}>
          <option value="">Define a new criterion</option>
          {room.criteria.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.period}
            </option>
          ))}
        </select>
      </Field>
      {!existing && (
        <>
          <Input
            label="Criterion name"
            name="name"
            required
            placeholder="Launch spend"
          />
          <div className="pair">
            <Input
              label="Scope"
              name="scope"
              required
              placeholder="European launch"
            />
            <Input
              label="Time period"
              name="period"
              required
              placeholder="Campaign total"
            />
          </div>
          <div className="pair">
            <Field label="Value type">
              <select value={type} onChange={(e) => T(e.target.value)}>
                {["number", "date", "boolean", "category"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field label="Constraint">
              <select name="strength">
                <option>Hard</option>
                <option>Preference</option>
              </select>
            </Field>
          </div>
          <Field label="Alternative value must be">
            <select name="operator" key={type}>
              {(type === "date" || type === "number"
                ? [
                    ["<=", "At most"],
                    [">=", "At least"],
                    ["=", "Equal to"],
                  ]
                : [["=", "Equal to"]]
              ).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      <div className="pair">
        <Input
          label="Confirmed threshold"
          name="value"
          required
          type={
            kind === "date" ? "date" : kind === "number" ? "number" : "text"
          }
          step="any"
          placeholder={kind === "boolean" ? "true or false" : ""}
        />
        {kind === "number" && (
          <Input
            label="Unit or currency"
            name="unit"
            required
            placeholder="USD"
          />
        )}
      </div>
      <Field label="Supporting passage">
        <EvidenceSelect name="source" items={room.evidence} />
      </Field>
      {existing && (
        <label className="check">
          <input type="checkbox" name="replace" />
          Supersede the previous threshold claims
        </label>
      )}
    </Form>
  );
}
export function AlternativeForm({ room, send }) {
  const [id, I] = useState(room.alternatives[0].id),
    selected = room.alternatives.find((a) => a.id === id),
    v = selected && last(selected);
  return (
    <>
      <Field label="Alternative to develop">
        <select value={id} onChange={(e) => I(e.target.value)}>
          {room.alternatives.map((a) => (
            <option key={a.id} value={a.id}>
              {last(a).name}
            </option>
          ))}
          <option value="">New alternative</option>
        </select>
      </Field>
      <Form
        key={id}
        label="Save alternative version"
        submit={(d) => {
          const claims = [];
          for (const c of room.criteria) {
            const mode = d[c.id + "mode"];
            if (!mode) continue;
            const parts = [];
            for (let i = 0; i < 4; i++) {
              const val = d[c.id + "value" + i],
                ev = d[c.id + "ev" + i];
              if (ev && val !== "")
                parts.push({
                  label: d[c.id + "label" + i] || "",
                  value: coerce(val, c.type),
                  unit: c.type === "number" ? d[c.id + "unit" + i] : c.type,
                  evidence: ev,
                });
            }
            claims.push({
              criterion: c.id,
              mode,
              parts,
              reason: d[c.id + "reason"] || "",
            });
          }
          send("revise", {
            ...(id ? { id } : {}),
            name: d.name,
            change: d.change,
            tradeoffs: d.tradeoffs,
            assumptions: d.assumptions,
            claims,
          });
        }}
      >
        <Input
          label="Alternative name"
          name="name"
          required
          defaultValue={v?.name}
        />
        <Input label="What changed?" name="change" required />
        <Area
          label="Assumptions"
          name="assumptions"
          defaultValue={v?.assumptions}
        />
        <Area label="Trade-offs" name="tradeoffs" defaultValue={v?.tradeoffs} />
        {room.criteria.map((c) => (
          <Claim
            key={id + c.id}
            c={c}
            v={v?.claims.find((x) => x.criterion === c.id)}
            evidence={room.evidence}
          />
        ))}{" "}
      </Form>
    </>
  );
}
function Claim({ c, v, evidence }) {
  const [mode, M] = useState(v?.mode || ""),
    [count, N] = useState(Math.min(4, Math.max(1, v?.parts?.length || 1)));
  return (
    <fieldset>
      <legend>
        {c.name} · {c.period}
      </legend>
      <Field label="Evaluation method">
        <select
          name={c.id + "mode"}
          value={mode}
          onChange={(e) => M(e.target.value)}
        >
          <option value="">Awaiting evidence</option>
          <option value="value">Confirmed value</option>
          {c.type === "number" && (
            <option value="sum">Sum of components</option>
          )}
          <option value="na">Not applicable</option>
        </select>
      </Field>
      {mode && (
        <>
          {Array.from({ length: mode === "na" ? 1 : count }, (_, i) => {
            const p = v?.parts[i];
            return (
              <div key={i}>
                {mode === "sum" && (
                  <Input
                    label="Component"
                    name={c.id + "label" + i}
                    defaultValue={p?.label}
                    required
                  />
                )}
                <div className="pair">
                  <Input
                    label={mode === "na" ? "Confirmed condition" : "Value"}
                    name={c.id + "value" + i}
                    defaultValue={String(p?.value ?? "")}
                    required
                    type={
                      mode === "na"
                        ? "text"
                        : c.type === "number"
                          ? "number"
                          : c.type === "date"
                            ? "date"
                            : "text"
                    }
                    step="any"
                  />
                  {c.type === "number" && (
                    <Input
                      label="Unit"
                      name={c.id + "unit" + i}
                      defaultValue={p?.unit || c.bounds[0]?.unit}
                      required
                    />
                  )}
                </div>
                <Field label="Evidence">
                  <EvidenceSelect
                    items={evidence}
                    defaultValue={p?.evidence || ""}
                    name={c.id + "ev" + i}
                  />
                </Field>
              </div>
            );
          })}
          {mode !== "na" && count < 4 && (
            <Btn onClick={() => N(count + 1)}>
              Add {mode === "sum" ? "component" : "source claim"}
            </Btn>
          )}
          {mode === "na" && (
            <Input
              label="Reason this does not apply"
              name={c.id + "reason"}
              required
            />
          )}
        </>
      )}
    </fieldset>
  );
}
export function ReviewForm({ r, send }) {
  const mine = r.round.own || {},
    [considered, S] = useState(mine.considered || []),
    [submitted, A] = useState(true);
  return (
    <Form
      label={submitted ? "Seal my assessment" : "Save private draft"}
      submit={(d) =>
        send("assessment", {
          ...d,
          round: r.round.number,
          considered,
          submitted,
          factsAccepted: d.factsAccepted === "on",
        })
      }
    >
      <Field label="My preference">
        <select name="preference" defaultValue={mine.preference || ""}>
          <option value="">Undecided</option>
          {r.alternatives.map((a) => (
            <option key={a.id} value={a.id}>
              {last(a).name}
            </option>
          ))}
        </select>
      </Field>
      <Area label="My reasoning" name="reason" defaultValue={mine.reason} />
      <fieldset>
        <legend>Evidence I considered</legend>
        {r.evidence
          .filter((e) => e.status === "Current")
          .map((e) => (
            <label key={e.id} className="check">
              <input
                type="checkbox"
                checked={considered.includes(e.id)}
                onChange={(ev) =>
                  S(
                    ev.target.checked
                      ? [...considered, e.id]
                      : considered.filter((i) => i !== e.id),
                  )
                }
              />
              {e.label}
            </label>
          ))}
      </fieldset>
      <label className="check">
        <input
          type="checkbox"
          name="factsAccepted"
          defaultChecked={mine.factsAccepted}
        />
        I accept the cited facts. My preference reflects a trade-off.
      </label>
      <details>
        <summary>Concerns, assumptions and suggested changes</summary>
        {[
          ["concerns", "Concerns or constraints"],
          ["assumptions", "Critical assumptions"],
          ["missing", "Missing information"],
          ["changes", "Suggested modifications"],
        ].map(([k, l]) => (
          <Area key={k} label={l} name={k} defaultValue={mine[k]} />
        ))}
      </details>
      <Field label="Save as">
        <select
          value={submitted ? "submit" : "draft"}
          onChange={(e) => A(e.target.value === "submit")}
        >
          <option value="submit">Final submission</option>
          <option value="draft">Private draft</option>
        </select>
      </Field>
    </Form>
  );
}
