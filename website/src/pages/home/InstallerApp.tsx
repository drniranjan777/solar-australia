import hexLight from '../../assets/hex-light.svg';
import roof from '../../assets/installer-roof.jpg';
import { Eyebrow, TickRow } from '../../components/ui';

export function InstallerApp() {
  return (
    <section id="installer-app" aria-labelledby="app-title" className="mx-auto max-w-[1328px] md:px-6">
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
          <figure aria-label="Example: the installer app checking a job setup selfie" className="mx-auto w-full max-w-[320px] rounded-[48px] bg-navy p-2.5">
            <div className="overflow-hidden rounded-[38px] bg-white pb-12">
              <div className="relative">
                <img src={roof} alt="Installer in a yellow hard hat fitting a solar panel on a roof" width={600} height={800} loading="lazy" className="block w-full" />
                <span className="absolute top-[9.75%] left-[30%] h-[32.5%] w-[32%] rounded-xl border-2 border-white" aria-hidden />
                <span className="absolute top-[44%] left-[46%] -translate-x-1/2 rounded-lg bg-white px-2.5 text-[13px] leading-[26px] whitespace-nowrap text-navy">Face found</span>
              </div>
              <div className="space-y-3.5 px-[22px] pt-6">
                <p className="font-display text-lg leading-[26px] font-semibold text-navy">Job setup selfie</p>
                <TickRow>Face matches Liam Foster</TickRow>
                <TickRow>Photo taken at the address</TickRow>
                <TickRow>Date and time recorded</TickRow>
              </div>
            </div>
          </figure>
        </div>
      </div>
    </section>
  );
}
