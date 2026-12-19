import { useId } from "react";
import { useAirlinesRef } from "@/data/referenceData";

interface Props {
  value: string;
  onChange: (operator: string) => void;
  disabled?: boolean;
  reviewEditable?: boolean;
}

/** Uses the canonical airline name so the report resolves the airline's contract. */
export default function OperatorSelect({ value, onChange, disabled, reviewEditable }: Props) {
  const id = useId();
  const { data: airlines = [], isLoading, isError } = useAirlinesRef();
  const options = airlines.filter(a => a.status === "Active");
  const legacy = value && !options.some(a => a.name === value);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
        Account / Operator <span className="text-destructive">*</span>
      </label>
      <select id={id} required aria-required="true" disabled={disabled || isLoading || isError}
        data-review-editable={reviewEditable ? "true" : undefined}
        className={`text-sm border rounded px-2.5 py-2 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-full ${!value.trim() ? "border-destructive/60" : ""}`}
        value={value} onChange={e => onChange(e.target.value)}>
        <option value="" disabled>{isLoading ? "Loading airlines…" : "Select an airline"}</option>
        {legacy && <option value={value}>{value} (current operator)</option>}
        {options.map(a => <option key={a.id} value={a.name}>{a.name}{a.iata_code ? ` (${a.iata_code})` : ""}</option>)}
      </select>
      {isError && <p role="alert" className="text-xs text-destructive">Unable to load airlines. Reopen the report to try again.</p>}
    </div>
  );
}