import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function FieldError({ id, errors }: { id: string; errors?: string[] }) {
  if (!errors?.length) return null;
  return (
    <p id={id} className="text-destructive text-sm">
      {errors[0]}
    </p>
  );
}

export function FormField({
  name,
  label,
  errors,
  hint,
  ...inputProps
}: React.ComponentProps<typeof Input> & { name: string; label: string; errors?: string[]; hint?: string }) {
  const errorId = `${name}-error`;
  return (
    <div className="grid gap-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        aria-invalid={errors?.length ? true : undefined}
        aria-describedby={errors?.length ? errorId : undefined}
        {...inputProps}
      />
      {hint && !errors?.length ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
      <FieldError id={errorId} errors={errors} />
    </div>
  );
}
