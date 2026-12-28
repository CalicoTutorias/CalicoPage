import AvailabilitySettings from "@/app/components/UnifiedAvailability/AvailabilitySettings";

/** `?publicar=1`: the tutor comes to choose the calendar their hours are read from. */
export default async function ConfiguracionPage({ searchParams }) {
  const { publicar } = await searchParams;
  return <AvailabilitySettings publish={publicar === "1"} />;
}
