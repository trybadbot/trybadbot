import React, { useEffect, useContext, useState } from 'react';
import { useRouter } from 'next/router';
import axios from 'axios';
import { Context } from '../scripts/_context';
import { Navbar, Footer } from '../components/LandingPage';
import { Manrope } from 'next/font/google';
import { Button } from '../components/LandingPage/Button';
import Loading from '../components/loader';

const manrope = Manrope({
    weight: ['400', '500', '600', '700'],
    subsets: ['latin'],
    display: 'swap',
});

export default function Return() {
    const [status, setStatus] = useState(null);
    const [customerEmail, setCustomerEmail] = useState('');
    const [loading, setLoading] = useState(true);
    const [countdown, setCountdown] = useState(30);
    const [countdownPP, setCountDownPP] = useState(30);
    const { token } = useContext(Context);
    const router = useRouter();

    useEffect(() => {
        if (!token) {
            console.error('Token is not available');
            return;
        }

        const fetchData = async () => {
            try {
                const queryString = window.location.search;
                const urlParams = new URLSearchParams(queryString);
                const sessionId = urlParams.get('session_id');

                if (!sessionId) {
                    console.error('Session ID is not available');
                    setLoading(false);
                    return;
                }

                const response = await axios.get(`/stripe/session_handler/session-status?session_id=${sessionId}`, {
                    headers: {
                        Authorization: token,
                    },
                });

                setStatus(response.data.status);
                console.log(response.data);
            } catch (error) {
                console.error('Error fetching session status:', error);
            } finally {
                setLoading(false);
            }
        };

        fetchData();
    }, [token]);

    useEffect(() => {
        if (!loading && (status === 'open' || status === 'complete')) {
            const countdownInterval = setInterval(() => {
                setCountdown((prevCountdown) => prevCountdown - 1);
            }, 1000);

            const timeout = setTimeout(() => {
                router.push('/premium/manage/');
            }, 30000);

            return () => {
                clearInterval(countdownInterval);
                clearTimeout(timeout);
            };
        }
    }, [loading, status, router]);

    useEffect(() => {
        const countdownInterval = setInterval(() => {
            setCountDownPP((prevCountdown) => prevCountdown - 1);
        }, 1000);

        const timeout = setTimeout(() => {
            router.push('/premium/manage/');
        }, 30000);

        return () => {
            clearInterval(countdownInterval);
            clearTimeout(timeout);
        };
    }, [loading, status, router]);

    if (loading) {
        return (
            <div className="tw-mt-20 tw-flex tw-justify-center">
                <Loading />
            </div>
        );
    }
    const sectionStyle = 'tw-max-w-[1240px] tw-m-auto tw-px-3 lg:tw-px-8';

    if (status === 'open' || status === 'complete') {
        return (
            <div className={`${manrope.className} landing-text tw-h-fit tw-w-full tw-bg-gray-900`}>
                <Navbar />
                <div className={`${sectionStyle} tw-mt-20 tw-h-full`}>
                    <div className="landing-para tw-flex tw-flex-col tw-justify-center tw-rounded-lg tw-bg-gray-850 tw-p-8">
                        <p className="tw-text-center tw-font-bold tw-text-[#b0b3cf]">Badbot | Dyno Labs, Inc</p>
                        <h3 className="tw-text-center tw-font-bold">Thank you for your business!</h3>
                        <Button
                            intent="secondary"
                            onClick={() => router.push('/premium/manage/')}
                            className="tw-m-auto tw-mt-10 tw-w-[30%] sm:tw-text-sm"
                        >
                            Start Managing Your Bot
                        </Button>
                        <span className="tw-mt-5 tw-text-center tw-text-sm tw-font-semibold tw-text-[#9699b3]">
                            You will be redirected in {countdown}s
                        </span>
                    </div>
                </div>
                <div className={`${sectionStyle} tw-h-full`}>
                    <Footer />
                </div>
            </div>
        );
    }
    return (
        <div className={`${manrope.className} landing-text tw-h-fit tw-w-full tw-bg-gray-900`}>
            <Navbar />
            <div className={`${sectionStyle} tw-mt-20 tw-h-full`}>
                <div className="landing-para tw-flex tw-flex-col tw-justify-center tw-rounded-lg tw-bg-gray-850 tw-p-8">
                    <p className="tw-text-center tw-font-bold tw-text-[#b0b3cf]">Badbot | Dyno Labs, Inc</p>
                    <h3 className="tw-text-center tw-font-bold">Thank you for your business!</h3>
                    <Button
                        intent="secondary"
                        onClick={() => router.push('/premium/manage/')}
                        className="tw-m-auto tw-mt-10 tw-w-[30%] sm:tw-text-sm"
                    >
                        Start Managing Your Bot
                    </Button>
                    <span className="tw-mt-5 tw-text-center tw-text-sm tw-font-semibold tw-text-[#9699b3]">
                        You will be redirected in {countdownPP}s
                    </span>
                </div>
            </div>
            <div className={`${sectionStyle} tw-h-full`}>
                <Footer />
            </div>
        </div>
    );
}
