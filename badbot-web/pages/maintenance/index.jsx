import { LogoBadBot } from '../../components/LandingPage/Icons';

export default function MaintenancePage() {
    return (
        <div
            className={'tw-flex tw-h-[100vh] tw-w-[100vw] tw-flex-col tw-items-center tw-justify-center tw-text-center'}
        >
            <LogoBadBot />
            <h1 className={'tw-text-6xl'}>We'll be back!</h1>
            <h4 className={'tw-text-xl'}>
                We're busy updating BadBot.
                <br /> Please check back soon.{' '}
            </h4>
        </div>
    );
}
