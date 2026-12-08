export function TripDatePicker({ date, onChange, disabled = false }: {
  date: string;
  onChange: (date: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="inventory-trip-date">
      Journey date
      <input aria-label="Journey date" type="date" value={date} disabled={disabled} onChange={(event) => {
        if (event.target.value) onChange(event.target.value);
      }} />
    </label>
  );
}
