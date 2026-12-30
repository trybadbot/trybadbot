import { Context } from '@script/_context';
import strings from '@script/locale';
import style from '@style/overview.module.css';
import Head from 'next/head';
import Script from 'next/script';
import { useContext, useEffect } from 'react';

export function Card({ title, icon, amount, colorsStyle, description }) {
    return (
        <div className={`${style.card} col-md`}>
            <div className={style[colorsStyle]}>
                <i className={`fas ${icon}`}></i>
                <div>
                    <h5>{title}</h5>
                    {description && <p>{description}</p>}
                </div>
            </div>
            <h3>
                {typeof amount === 'string'
                    ? amount.split('undefined').join('00')
                    : amount?.toFixed().replace(/(\d)(?=(\d{3})+(?!\d))/g, '$1,') || '0000'}
            </h3>
        </div>
    );
}

export default function Dashboard() {
    const { user } = useContext(Context);

    useEffect(() => {
        // setupConsent().catch((e) => console.error(`Error while setting up consent: ${JSON.stringify(e)}`));

        if (typeof window !== 'undefined') {
            window.tude = window.tude || { cmd: [] };
            window.tude.cmd.push(function () {
                window.tude.setPageTargeting({
                    pageType: 'dashboard',
                    section: 'user-dashboard',
                });
                window.tude.refreshAdsViaDivMappings([
                    {
                        divId: 'badbot-ad-display',
                        baseDivId: 'pb-slot-probot-display-1',
                    },
                ]);
            });
        }
    }, []);

    return (
        <div className={style.container}>
            <Head>
                <title>
                    {strings.dashboard} - {strings.probot}
                </title>
            </Head>

            <Script
                src="https://www.googletagservices.com/tag/js/gpt.js"
                strategy="lazyOnload"
                onError={() => console.log('[Ads] GPT script blocked or failed to load')}
            />

            <Script
                src="https://dn0qt3r0xannq.cloudfront.net/blitz-ONuZ1Ty9qx/dyno-default/prebid-load.js"
                strategy="lazyOnload"
                onError={() => console.log('[Ads] Prebid script blocked or failed to load')}
            />

            <div className="row ms-1 me-1 mb-3 gap-3">
                <Card title={strings.credits} colorsStyle="credits" icon="fa-cedi-sign" amount={user?.credits} />
                <Card title={strings.level} colorsStyle="level" icon="fa-star" amount={user?.level} />
                <Card title={strings.rank} colorsStyle="rank" icon="fa-medal" amount={user?.rank} />
                <Card title={strings.reputation} colorsStyle="reputation" icon="fa-star" amount={user?.rep} />
            </div>
            {/* Ad Display */}
            <div className="tw-mt-5">
                <div id="badbot-ad-display"></div>
            </div>
        </div>
    );
}
