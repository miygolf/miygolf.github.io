import type { Field, Option } from "@/components/form/fields";
export const LESSON_TYPES: Option[] = [["private", "Private lesson"], ["group", "Group lesson"], ["on_course_9", "9-hole coaching"], ["on_course_18", "18-hole coaching"], ["programme", "Programme or clinic"], ["custom", "Other"]].map(([value, label]) => ({ value: value!, label: label! }));
export const lessonType = (v: string) => LESSON_TYPES.find((x) => x.value === v)?.label ?? v;
export function lessonFields(o: { students?: Option[]; coaches: Option[]; places: Option[] }): Field[] {
  return [
    ...(o.students ? [{ name: "student_ids", label: "Students", type: "multi", options: o.students, required: true } as Field] : []),
    { name: "coach_id", label: "Coach", type: "select", options: o.coaches, required: true }, { name: "lesson_type", label: "Type", type: "select", options: LESSON_TYPES, required: true, half: true }, { name: "duration", label: "Minutes", type: "int", half: true },
    { name: "lesson_at", label: "Date and time", type: "datetime", required: true }, { name: "location", label: "Location", type: "select", options: o.places },
    { name: "completed", label: "This lesson was already given", type: "check" },
    { name: "use_package", label: "Take it from the student's package", type: "check" }, { name: "fee", label: "Price per student (RM)", type: "money", required: true, when: ["use_package", "false"], hint: "An invoice is made for each student when the lesson is given" },
    { name: "notes", label: "Notes", type: "textarea" },
  ];
}
export const packageFields: Field[] = [
  { name: "package_name", label: "Name", required: true }, { name: "lesson_type", label: "Type", type: "select", options: LESSON_TYPES, required: true }, { name: "price", label: "Price (RM)", type: "money", required: true, half: true }, { name: "session_count", label: "Lessons", type: "int", required: true, half: true },
  { name: "duration_minutes", label: "Minutes each", type: "int", required: true, half: true }, { name: "validity_days", label: "Valid for (days)", type: "int", half: true, hint: "Empty = no expiry" }, { name: "is_active", label: "On sale", type: "check" },
];
