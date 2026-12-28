import YarnLoader from '../../components/BrandMotion/YarnLoader';

export default function LoginLoading() {
  return (
    <div className="grid min-h-dvh place-items-center bg-[var(--card)]">
      <YarnLoader />
    </div>
  );
}
