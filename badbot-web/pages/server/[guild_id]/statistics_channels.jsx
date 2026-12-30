import { useContext, useState, useRef } from 'react';
import { Context } from '@script/_context';
import PagesTitle from '@component/PagesTitle';
import Unsaved from '@component/unsaved';
import strings from '@script/locale';
import Select from 'react-select';
import Switch from 'react-switch';
import makeAnimated from 'react-select/animated';
import Premium from '@component/premium/pricing';
import { CHANNELS_STYLES } from '@script/constants';

const STATISTICS_OPTIONS = [
    { value: '[MembersCount]', label: strings.statistics_members_count ?? 'Members Count' },
    { value: '[BotsCount]', label: strings.statistics_bots_count ?? 'Bots Count' },
    { value: '[OnlineCount]', label: strings.statistics_online_count ?? 'Online Count' },
    { value: '[OfflineCount]', label: strings.statistics_offline_count ?? 'Offline Count' },
    { value: '[BoostsCount]', label: strings.statistics_boosts_count ?? 'Boosts Count' },
    { value: '[ChannelsCount]', label: strings.statistics_channels_count ?? 'Channels Count' },
    { value: '[RolesCount]', label: strings.statistics_roles_count ?? 'Roles Count' },
    { value: '[VoiceConnected]', label: strings.statistics_voice_connected ?? 'Voice Connected' },
];

const CHANNEL_TYPE_OPTIONS = [
    { value: 0, label: `${strings.channel_type_text}` },
    { value: 2, label: `${strings.channel_type_voice}` },
    { value: 13, label: `${strings.channel_type_stage}` },
];

function StatisticCard({ status, index, updateStatus, removeStatus, guild, allStatuses }) {
    const inputRefs = useRef({});
    const [isExpanded, setIsExpanded] = useState(true);

    const insertPlaceholder = (placeholder) => {
        const input = inputRefs.current[`channelName-${index}`];
        if (input) {
            const start = input.selectionStart;
            const end = input.selectionEnd;
            const currentValue = status.channelName || '';
            const newValue = currentValue.slice(0, start) + placeholder + currentValue.slice(end);
            updateStatus(index, 'channelName', newValue);

            setTimeout(() => {
                input.focus();
                const newPosition = start + placeholder.length;
                input.setSelectionRange(newPosition, newPosition);
            }, 0);
        }
    };

    const getCurrentStatisticInInput = () => {
        const channelName = status.channelName || '';
        return STATISTICS_OPTIONS.find((stat) => channelName.includes(stat.value));
    };

    const getAvailableStatistics = () => {
        const currentStatInInput = getCurrentStatisticInInput();
        const usedStatistics = allStatuses
            .filter((_, idx) => idx !== index)
            .map((s) => {
                const channelName = s.channelName || '';
                return STATISTICS_OPTIONS.find((stat) => channelName.includes(stat.value))?.value;
            })
            .filter(Boolean);

        return STATISTICS_OPTIONS.filter((option) => !usedStatistics.includes(option.value));
    };

    const handleStatisticChange = (selectedOption) => {
        if (selectedOption?.value) {
            insertPlaceholder(selectedOption.value);
        }
    };

    const isSelectDisabled = () => {
        return getCurrentStatisticInInput() !== undefined;
    };

    return (
        <div className="mt-15 tw-rounded-lg tw-bg-grey-4">
            <div
                className="d-flex align-items-center justify-content-between tw-relative tw-top-5 tw-px-10 tw-py-3"
                style={{ cursor: 'pointer' }}
                onClick={() => setIsExpanded(!isExpanded)}
            >
                <div className="d-flex align-items-center gap-2">
                    <span className="tw-rounded-md tw-bg-grey-3 tw-p-1 tw-px-2 tw-text-sm">#{index + 1}</span>
                    <h5 className="mb-0">{strings.statistics_word || 'Statistic'}</h5>
                </div>

                <div className="d-flex align-items-center gap-2">
                    <button
                        className="btn btn-sm tw-rounded-md tw-bg-red-500/10 tw-p-2 tw-px-3 tw-text-red-400"
                        onClick={(e) => {
                            e.stopPropagation();
                            removeStatus(index);
                        }}
                    >
                        <i className="fas fa-trash tw-text-red-500"></i>
                    </button>
                    <i
                        className="fas fa-chevron-down text-[#ffff]"
                        style={{
                            transition: 'transform 0.3s ease-in-out',
                            transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                        }}
                    ></i>
                </div>
            </div>

            <div
                className="accordion-content tw-px-10 tw-pb-10"
                style={{
                    maxHeight: isExpanded ? '1000px' : '0',
                    overflow: isExpanded ? 'visible' : 'hidden',
                    transition: 'max-height 0.3s ease-in-out, opacity 0.3s ease-in-out',
                    opacity: isExpanded ? 1 : 0,
                }}
            >
                <div className="mt-15">
                    <div className="mt-15">
                        <label className="control-label" htmlFor={`channelName-${index}`}>
                            {strings.statistics_channels_channel_name}
                        </label>
                        <input
                            ref={(el) => (inputRefs.current[`channelName-${index}`] = el)}
                            className="form-control"
                            type="text"
                            id={`channelName-${index}`}
                            placeholder={strings.statistics_placeholder_example}
                            value={status.channelName || ''}
                            onChange={(e) => updateStatus(index, 'channelName', e.target.value)}
                        />

                        <div className="mt-15">
                            <label className="control-label" htmlFor={`statistic-${index}`}>
                                {strings.statistics_select_statistic_type}
                            </label>
                            <Select
                                value={getCurrentStatisticInInput() || null}
                                onChange={handleStatisticChange}
                                inputId={`statistic-${index}`}
                                classNamePrefix="formselect"
                                options={getAvailableStatistics()}
                                placeholder={
                                    isSelectDisabled()
                                        ? strings.statistics_already_used
                                        : strings.statistics_select_statistic_type
                                }
                                isDisabled={isSelectDisabled()}
                                isClearable={false}
                                menuPortalTarget={document.body}
                                styles={{
                                    menuPortal: (base) => ({ ...base, zIndex: 9999 }),
                                    control: (base) => ({
                                        ...base,
                                        opacity: isSelectDisabled() ? 0.6 : 1,
                                    }),
                                }}
                            />
                        </div>
                    </div>

                    <div className="row mt-20">
                        <div className="col-12 col-md-6 mb-3 mb-md-0">
                            <label className="control-label" htmlFor={`type-${index}`}>
                                {strings.channel_type || 'Channel Type'}
                            </label>
                            <Select
                                value={CHANNEL_TYPE_OPTIONS.find((opt) => opt.value === status.type)}
                                onChange={(selected) => updateStatus(index, 'type', selected.value)}
                                inputId={`type-${index}`}
                                classNamePrefix="formselect"
                                options={CHANNEL_TYPE_OPTIONS}
                                placeholder={strings.channel_type_placeholder}
                                menuPortalTarget={document.body}
                                styles={{ menuPortal: (base) => ({ ...base, zIndex: 9999 }) }}
                            />
                        </div>

                        <div className="col-12 col-md-6">
                            <label className="control-label" htmlFor={`channel-${index}`}>
                                {strings.target_channel}
                            </label>
                            <Select
                                value={
                                    guild.channels &&
                                    guild.channels
                                        .filter(
                                            (channel) =>
                                                (status.type === 0 && channel.type === 0) ||
                                                (status.type === 2 && channel.type === 2) ||
                                                (status.type === 13 && channel.type === 13),
                                        )
                                        .filter((channel) => channel.id === status.channelId)
                                        .map((channel) => ({
                                            label: `${channel.type === 0 ? '#' : channel.type === 2 ? '' : ''} ${
                                                channel.name
                                            }`,
                                            value: channel.id,
                                        }))[0]
                                }
                                onChange={(selected) => updateStatus(index, 'channelId', selected?.value || '')}
                                inputId={`channel-${index}`}
                                classNamePrefix="formselect"
                                options={
                                    guild.channels &&
                                    guild.channels
                                        .filter(
                                            (channel) =>
                                                (status.type === 0 && channel.type === 0) ||
                                                (status.type === 2 && channel.type === 2) ||
                                                (status.type === 13 && channel.type === 13),
                                        )
                                        .map((channel) => ({
                                            label: `${channel.type === 0 ? '#' : channel.type === 2 ? '' : ''} ${
                                                channel.name
                                            }`,
                                            value: channel.id,
                                        }))
                                }
                                components={makeAnimated()}
                                placeholder={strings.select_placeholder_select}
                                isClearable
                                menuPortalTarget={document.body}
                                styles={{ menuPortal: (base) => ({ ...base, zIndex: 9999 }) }}
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function VoiceOnline() {
    const { guild } = useContext(Context);
    const [state, setStates] = useState(
        guild?.voice_online || {
            no_bots: false,
            hiddenChannels: [],
            status: [],
        },
    );

    const setState = (object) => setStates((prevState) => ({ ...prevState, ...object }));

    const addStatus = () => {
        const newStatus = {
            channelName: '',
            type: 0,
            channelId: '',
            selectedStatistic: '',
        };
        setState({ status: [...(state.status || []), newStatus] });
    };

    const updateStatus = (index, field, value) => {
        const updatedStatus = [...(state.status || [])];
        updatedStatus[index] = { ...updatedStatus[index], [field]: value };
        setState({ status: updatedStatus });
    };

    const removeStatus = (index) => {
        const updatedStatus = [...(state.status || [])];
        updatedStatus.splice(index, 1);
        setState({ status: updatedStatus });
    };

    if (!guild.vip) return <Premium />;

    return (
        <>
            <PagesTitle
                data={{
                    name: strings.statistics_channels,
                    description: strings.statistics_channels_description,
                    module: 'vn',
                }}
            />
            <Unsaved
                method="voice_online"
                state={state}
                setStates={setStates}
                default={{
                    hiddenChannels: [],
                    no_bots: false,
                    status: [],
                }}
            />

            <div className="d-flex mb-3 tw-items-end tw-justify-end">
                <button className="btn btn-primary d-flex align-items-center gap-1 tw-rounded-lg" onClick={addStatus}>
                    {strings.statistics_channels_no_configure_add || 'Add Statistic'}
                </button>
            </div>

            {(state.status || []).map((status, index) => (
                <StatisticCard
                    key={index}
                    status={status}
                    index={index}
                    updateStatus={updateStatus}
                    removeStatus={removeStatus}
                    guild={guild}
                    allStatuses={state.status || []}
                />
            ))}

            {(!state.status || state.status.length === 0) && (
                <div className="black-container pa-15 mt-15 text-center">
                    <i className="fas fa-chart-line fa-3x mb-3"></i>
                    <h5 className="tw-text-white">{strings.statistics_none_configured_title}</h5>
                    <p className="mb-3 px-2 tw-text-white/70">{strings.statistics_none_configured_description}</p>
                    <button
                        className="btn btn-primary w-100 w-md-auto"
                        onClick={addStatus}
                        style={{ maxWidth: '300px' }}
                    >
                        <i className="fas fa-plus me-2"></i>
                        {strings.statistics_add_first_statistic}
                    </button>
                </div>
            )}

            <div className="mt-25 tw-rounded-lg tw-bg-grey-4 tw-p-10">
                <h5 className="mb-15">{strings.additional_settings}</h5>

                <label className="control-label" htmlFor="hidden_channels">
                    {strings.hidden_channels}
                </label>
                <Select
                    value={
                        guild.channels &&
                        guild.channels
                            .filter(
                                (channel) =>
                                    channel.type === 2 &&
                                    state?.hiddenChannels?.map((c) => c.value || c).includes(channel.id),
                            )
                            .map((channel) => ({ label: channel.name, value: channel.id }))
                    }
                    onChange={(values) => setState({ hiddenChannels: values.map(({ value }) => value) })}
                    inputId="hidden_channels"
                    classNamePrefix="formselect"
                    isMulti
                    options={
                        guild.channels &&
                        guild.channels
                            .filter((channel) => channel.type === 2)
                            .map((channel) => ({ label: channel.name, value: channel.id }))
                    }
                    components={makeAnimated()}
                    placeholder={strings.select_placeholder_select}
                    styles={CHANNELS_STYLES}
                />

                <div className="d-flex flex-column flex-sm-row justify-content-between align-items-start align-items-sm-center mt-15 gap-2">
                    <label
                        className="control-label d-flex align-items-center gap-2 mb-2 mb-sm-0"
                        htmlFor="no_bots"
                        onClick={() => setState({ no_bots: !state?.no_bots })}
                        style={{ cursor: 'pointer' }}
                    >
                        {strings.no_bots}
                    </label>
                    <Switch
                        checked={state?.no_bots ? state?.no_bots : false}
                        onChange={(val) => setState({ no_bots: val })}
                        onColor="#5865F2"
                        handleDiameter={27}
                        height={30}
                        uncheckedIcon={false}
                        checkedIcon={false}
                        boxShadow="0px 1px 5px rgba(0, 0, 0, 0.6)"
                        activeBoxShadow="0px 0px 1px 10px rgba(0, 0, 0, 0.2)"
                        aria-label="reaction role"
                        width={60}
                        className="dramexSwi"
                        id="material-switch"
                    />
                </div>
            </div>
        </>
    );
}
