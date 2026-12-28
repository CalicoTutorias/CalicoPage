import { redirect } from "next/navigation";
import routes from "../../../routes";

/** The tutor's events live in "Mis sesiones": the menu and old links land there, already filtered. */
export default function TutorEventosPage() {
  redirect(routes.TUTOR_SESSIONS_EVENTS);
}
