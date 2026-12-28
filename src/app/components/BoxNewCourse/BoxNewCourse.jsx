import React from "react";
import { GraduationCap, ArrowRight } from "lucide-react";
import { useI18n } from "../../../lib/i18n";

const BoxNewCourse = ({ name, detail, number, tone = "default", note = null }) => {
  const { t } = useI18n();
  const isTutorTone = tone === "tutor";
  const border = isTutorTone
    ? "border-[color:var(--calico-blue-tutor)]/20 hover:border-[color:var(--calico-blue-tutor)]/60"
    : "border-[var(--calico-green)]/20 hover:border-[var(--calico-green)]/60";
  const iconWrap = isTutorTone
    ? "bg-[var(--calico-blue-tutor)]/10 group-hover:bg-[var(--calico-blue-tutor)]/20"
    : "bg-[var(--calico-green)]/10 group-hover:bg-[var(--calico-green)]/20";
  const iconColor = isTutorTone ? "text-[var(--calico-blue-tutor)]" : "text-[var(--calico-green)]";
  const titleColor = isTutorTone ? "text-[var(--calico-blue-tutor-ink)]" : "text-[var(--calico-green-ink)]";
  const arrowColor = isTutorTone ? "text-[var(--calico-blue-tutor)]" : "text-[var(--calico-green)]";

  return (
    <div className={`group flex items-center justify-between bg-white border ${border} rounded-xl px-4 py-4 cursor-pointer transition-all duration-200 hover:shadow-md hover:-translate-y-0.5`}>
      <div className="flex items-center gap-3 min-w-0">
        <div className={`p-2 ${iconWrap} rounded-lg flex-shrink-0 transition-colors`}>
          <GraduationCap className={`w-4 h-4 ${iconColor}`} />
        </div>
        <div className="min-w-0">
          <p className={`font-semibold ${titleColor} text-sm leading-tight truncate`}>{name}</p>
          {detail && <p className="text-xs text-[var(--calico-body-muted)] mt-0.5 truncate">{detail}</p>}
          <p className="text-xs text-gray-400 mt-0.5">
            {note ?? `${number} ${number === 1 ? t('boxCourse.tutor') : t('boxCourse.tutors')}`}
          </p>
        </div>
      </div>
      <ArrowRight className={`w-4 h-4 ${arrowColor} flex-shrink-0 ml-2 opacity-0 group-hover:opacity-100 transition-opacity`} />
    </div>
  );
};

export default BoxNewCourse;
