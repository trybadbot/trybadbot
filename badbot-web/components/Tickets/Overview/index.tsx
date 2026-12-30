import { Unlock, Lock, Clock, Ticket2 } from 'iconsax-react';
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { useContext, useEffect, useState, useCallback } from 'react';
import { Context } from '@script/_context';
import axios from 'axios';
import moment from 'moment';
import Select from 'react-select';
import Loading from '@component/loader';
import strings from '@script/locale';

function Overview() {
    const { guild } = useContext(Context);

    const [loading, setLoading] = useState(true);
    const [statsData, setStatsData] = useState(null);
    const [selectedPeriod, setSelectedPeriod] = useState('30');

    const PERIOD_OPTIONS = [
        { value: '7', label: '7 Days' },
        { value: '30', label: '30 Days' },
        { value: '90', label: '90 Days', isDisabled: guild.botnumber < 2 },
    ];

    const fetchStats = useCallback(
        async (days) => {
            if (!guild?.id) return;

            try {
                setLoading(true);
                const { data } = await axios.get(`/guilds/${guild.id}/ticket-stats?days=${days}`);
                setStatsData(data);
            } catch (error) {
                console.error('Failed to fetch ticket stats:', error);
            } finally {
                setLoading(false);
            }
        },
        [guild?.id],
    );

    useEffect(() => {
        if (guild?.id) {
            fetchStats(selectedPeriod);
        }
    }, [guild?.id, selectedPeriod, fetchStats]);

    const formatTime = (seconds) => {
        if (!seconds) return 'N/A';
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        if (hours > 0) return `${hours}h ${minutes}m`;
        return `${minutes}m`;
    };

    const chartData =
        statsData?.daily_stats?.map((stat) => ({
            date: moment(stat.date).format('MM-DD'),
            created: stat.created,
            closed: stat.closed,
        })) || [];

    const panelData =
        statsData?.tickets_by_panel?.map((panel) => ({
            name: panel.panel_name,
            count: panel.count,
        })) || [];

    if (loading) {
        return <Loading type={'sm'} />;
    }

    if (!statsData) {
        return (
            <div className="tw-flex tw-h-64 tw-items-center tw-justify-center">
                <div className="tw-text-grey-text2">Failed to load ticket statistics</div>
            </div>
        );
    }

    return (
        <div>
            <div className="tw-mb-3 tw-flex tw-items-center tw-justify-between">
                <h2 className="tw-font-normal">{strings.tickets_overview || 'Overview'}</h2>
                <div className="tw-w-32">
                    <Select
                        value={PERIOD_OPTIONS.find((opt) => opt.value === selectedPeriod)}
                        onChange={(option) => setSelectedPeriod(option.value)}
                        options={PERIOD_OPTIONS}
                        className="formselect"
                        classNamePrefix="formselect"
                        isSearchable={false}
                        menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                    />
                </div>
            </div>

            <div className="tw-mb-3 tw-grid tw-grid-cols-4 tw-gap-3 lg:tw-grid-cols-4 md:tw-grid-cols-2 sm:tw-grid-cols-1">
                <div className="tw-flex tw-items-center tw-gap-5 tw-rounded-xl tw-bg-grey-4 tw-p-4 tw-px-5">
                    <div className="tw-flex tw-h-max tw-w-max tw-justify-center tw-rounded-xl tw-bg-grey-2/70 tw-p-2.5 tw-px-2.5">
                        <Ticket2 variant="Bold" />
                    </div>
                    <div>
                        <p style={{ marginTop: 0, marginBottom: 0 }} className="tw-font-medium tw-text-white/70">
                            {strings.tickets_total || 'Total Tickets'}
                        </p>
                        <h2 style={{ marginTop: 0, marginBottom: 0 }}>{statsData.summary.total_tickets}</h2>
                    </div>
                </div>
                <div className="tw-flex tw-items-center tw-gap-5 tw-rounded-xl tw-bg-grey-4 tw-p-4 tw-px-5">
                    <div className="tw-flex tw-h-max tw-w-max tw-justify-center tw-rounded-xl tw-bg-grey-2/70 tw-p-2.5 tw-px-2.5">
                        <Unlock variant="Bold" />
                    </div>
                    <div>
                        <p style={{ marginTop: 0, marginBottom: 0 }} className="tw-font-medium tw-text-white/70">
                            {strings.tickets_open_tickets || 'Opened Tickets'}
                        </p>
                        <h2 style={{ marginTop: 0, marginBottom: 0 }}>{statsData.summary.open_tickets}</h2>
                    </div>
                </div>
                <div className="tw-flex tw-items-center tw-gap-5 tw-rounded-xl tw-bg-grey-4 tw-p-4 tw-px-5">
                    <div className="tw-flex tw-h-max tw-w-max tw-justify-center tw-rounded-xl tw-bg-grey-2/70 tw-p-2.5 tw-px-2.5">
                        <Lock variant="Bold" />
                    </div>
                    <div>
                        <p style={{ marginTop: 0, marginBottom: 0 }} className="tw-font-medium tw-text-white/70">
                            {strings.tickets_closed_tickets || 'Closed Tickets'}
                        </p>
                        <h2 style={{ marginTop: 0, marginBottom: 0 }}>{statsData.summary.closed_tickets}</h2>
                    </div>
                </div>
                <div className="tw-flex tw-items-center tw-gap-5 tw-rounded-xl tw-bg-grey-4 tw-p-4 tw-px-5">
                    <div className="tw-flex tw-h-max tw-w-max tw-justify-center tw-rounded-xl tw-bg-grey-2/70 tw-p-2.5 tw-px-2.5">
                        <Clock variant="Bold" />
                    </div>
                    <div>
                        <p style={{ marginTop: 0, marginBottom: 0 }} className="tw-font-medium tw-text-white/70">
                            {strings.tickets_response_time || 'Response Time'}
                        </p>
                        <h2 style={{ marginTop: 0, marginBottom: 0 }}>
                            {formatTime(statsData.summary.avg_response_time_seconds)}
                        </h2>
                    </div>
                </div>
            </div>

            <div className="tw-grid tw-grid-cols-2 tw-gap-3 md:tw-grid-cols-2 sm:tw-grid-cols-1">
                <div>
                    <div className="tw-h-[340px] tw-rounded-lg tw-bg-grey-4 tw-p-4">
                        <div style={{ marginBottom: '15px' }}>{strings.tickets_graph_panel || 'Tickets by Panel'}</div>
                        {panelData.length > 0 ? (
                            <ResponsiveContainer>
                                <BarChart data={panelData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#393943" />
                                    <XAxis dataKey="name" stroke="#a5a5a8" tick={{ fill: '#a5a5a8' }} />
                                    <YAxis stroke="#a5a5a8" tick={{ fill: '#a5a5a8' }} />
                                    <Tooltip
                                        contentStyle={{
                                            backgroundColor: '#292930',
                                            border: '1px solid #434350',
                                            borderRadius: '8px',
                                            color: '#ffffff',
                                        }}
                                        labelStyle={{ color: '#ffffff' }}
                                        cursor={{ fill: 'rgba(255, 255, 255, 0.05)' }}
                                    />
                                    <Bar dataKey="count" fill="#5865f2" radius={[8, 8, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className="tw-flex tw-h-full tw-items-center tw-justify-center">
                                <div className="tw-text-grey-text2">
                                    {strings.tickets_no_panel_data || 'No Panel Data Available'}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                <div>
                    <div className="tw-h-[340px] tw-rounded-lg tw-bg-grey-4 tw-p-4">
                        <div style={{ marginBottom: '15px' }}>{strings.tickets_activity || 'Daily Activity'}</div>
                        {chartData.length > 0 ? (
                            <ResponsiveContainer>
                                <AreaChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#393943" />
                                    <XAxis dataKey="date" stroke="#a5a5a8" tick={{ fill: '#a5a5a8' }} />
                                    <YAxis stroke="#a5a5a8" tick={{ fill: '#a5a5a8' }} />
                                    <Tooltip
                                        contentStyle={{
                                            backgroundColor: '#292930',
                                            border: '1px solid #434350',
                                            borderRadius: '8px',
                                            color: '#ffffff',
                                        }}
                                        labelStyle={{ color: '#ffffff' }}
                                    />
                                    <Area
                                        type="monotone"
                                        dataKey="created"
                                        stackId="1"
                                        stroke="#5865f2"
                                        fill="#5865f2"
                                        fillOpacity={0.6}
                                        name="Created"
                                    />
                                    <Area
                                        type="monotone"
                                        dataKey="closed"
                                        stackId="1"
                                        stroke="#42b581"
                                        fill="#42b581"
                                        fillOpacity={0.6}
                                        name="Closed"
                                    />
                                </AreaChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className="tw-flex tw-h-full tw-items-center tw-justify-center">
                                <div className="tw-text-grey-text2">
                                    {strings.tickets_no_activity || 'No activity data available'}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default Overview;
