import { useState } from 'react';
import PagesTitle from '@component/PagesTitle';
import Overview from './Overview';
import Panels from './Panels';
import Logs from './Logs';
import { useContext } from 'react';
import { Context } from '@script/_context';
import Premium from '@component/premium/pricing';
import strings from '@script/locale';

function TicketsModule() {
    const { guild } = useContext(Context);
    const [activeTab, setActiveTab] = useState('overview');

    if (!guild.vip) return <Premium />;

    return (
        <div>
            <PagesTitle
                className=""
                needInput={false}
                data={{
                    name: `${strings.tickets || 'Tickets'}`,
                    module: 'tickets',
                }}
            />

            <div className="tw-mt-5">
                <ul
                    className="tw-m-0 tw-flex tw-w-full tw-list-none tw-flex-row tw-gap-2 tw-overflow-hidden tw-rounded-xl tw-bg-grey-4 tw-p-2 md:tw-flex-row sm:tw-flex-col"
                    role="tablist"
                >
                    <li role="presentation" className="tw-w-full">
                        <button
                            className={`tw-w-full tw-rounded-lg tw-border-none tw-px-4 tw-py-3 tw-text-white tw-transition-all tw-duration-200 ${
                                activeTab === 'overview' ? 'tw-bg-[#5865f2]' : 'tw-bg-grey-2 hover:tw-bg-grey-2/70'
                            }`}
                            onClick={() => setActiveTab('overview')}
                            role="tab"
                            aria-selected={activeTab === 'overview'}
                        >
                            {strings.tickets_overview || 'Overview'}
                        </button>
                    </li>
                    <li className="tw-w-full" role="presentation">
                        <button
                            className={`tw-w-full tw-rounded-lg tw-border-none tw-px-4 tw-py-3 tw-text-white tw-transition-all tw-duration-200 ${
                                activeTab === 'panels' ? 'tw-bg-[#5865f2]' : 'tw-bg-grey-2 hover:tw-bg-grey-2/70'
                            }`}
                            onClick={() => setActiveTab('panels')}
                            role="tab"
                            aria-selected={activeTab === 'panels'}
                        >
                            {strings.ticket_panels || 'Ticket Panels'}
                        </button>
                    </li>
                    <li className="tw-w-full" role="presentation">
                        <button
                            className={`tw-w-full tw-rounded-lg tw-border-none tw-px-4 tw-py-3 tw-text-white tw-transition-all tw-duration-200 ${
                                activeTab === 'logs' ? 'tw-bg-[#5865f2]' : 'tw-bg-grey-2 hover:tw-bg-grey-2/70'
                            }`}
                            onClick={() => setActiveTab('logs')}
                            role="tab"
                            aria-selected={activeTab === 'logs'}
                        >
                            {strings.tickets_logs || 'Ticket Logs'}
                        </button>
                    </li>
                </ul>

                <div className="tw-mt-6">
                    {activeTab === 'overview' && <Overview />}
                    {activeTab === 'panels' && <Panels />}
                    {activeTab === 'logs' && <Logs />}
                </div>
            </div>
        </div>
    );
}

export default TicketsModule;
