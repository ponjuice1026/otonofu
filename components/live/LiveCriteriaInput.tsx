"use client";

import { RatingSlider } from "@/components/ui/RatingSlider";
import { StarRating } from "@/components/ui/StarRating";
import {
  LIVE_RATING_CRITERIA,
  averageLiveCriteria,
  isCompleteLiveCriteria,
  type LiveCriteriaRatings,
} from "@/lib/lives/criteria";

type Props = {
  value: LiveCriteriaRatings;
  onChange: (value: LiveCriteriaRatings) => void;
  disabled?: boolean;
};

export function LiveCriteriaInput({ value, onChange, disabled = false }: Props) {
  const complete = isCompleteLiveCriteria(value);
  return (
    <div className="flex flex-col gap-4">
      {LIVE_RATING_CRITERIA.map(({ key, label, formField }) => (
        <div
          key={key}
          className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="text-sm text-[var(--muted-foreground)] sm:w-28">{label}</span>
          <RatingSlider
            name={formField}
            value={value[key]}
            onChange={(score) => onChange({ ...value, [key]: score })}
            disabled={disabled}
            className="w-full sm:max-w-xs"
          />
        </div>
      ))}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] p-3">
        <span className="text-sm text-[var(--muted-foreground)]">総合（4項目の平均）</span>
        {complete ? (
          <StarRating value={averageLiveCriteria(value)} size="lg" />
        ) : (
          <span className="text-sm text-[var(--muted)]">4項目すべて評価してください</span>
        )}
      </div>
    </div>
  );
}
