import hexLight from '../../assets/hex-light.svg';
import selfieCheck from '../../assets/installer-app-selfie.webp';
import { Eyebrow, TickRow } from '../../components/ui';

export function InstallerApp() {
  return (
    <section data-rise id="installer-app" aria-labelledby="app-title" className="mx-auto max-w-[1328px] md:px-6">
      <div className="relative overflow-hidden bg-panel px-5 py-14 md:rounded-[36px] md:px-12 lg:py-[72px] xl:px-[100px]">
        <img src={hexLight} alt="" className="absolute -top-[265px] -left-[185px] hidden w-[400px] lg:block" />
        <img src={hexLight} alt="" className="absolute right-[250px] -bottom-[196px] hidden w-[400px] lg:block" />
        <div className="relative grid items-center gap-12 lg:grid-cols-[1fr_320px]">
          <div>
            <Eyebrow>Installer app</Eyebrow>
            <h2 id="app-title" className="text-h2 max-w-[560px]">
              One clear list for the crew on the roof
            </h2>
            <p className="text-lead mt-5 max-w-[620px]">The installer app shows what to capture next, checks it straight away, and says exactly what to retake.</p>
            <div className="mt-6 space-y-3">
              <TickRow>Guided photos for each stage</TickRow>
              <TickRow>Signatures on the phone, or by email or SMS</TickRow>
              <TickRow>Submit to the retailer in one tap</TickRow>
            </div>
          </div>
          <img
            src={selfieCheck}
            alt="Example of the installer app checking a job setup selfie: face found, face matches Liam Foster, photo taken at the address, date and time recorded."
            width={1000}
            height={2000}
            loading="lazy"
            className="mx-auto block h-auto w-full max-w-[320px]"
          />
        </div>
      </div>
    </section>
  );
}
