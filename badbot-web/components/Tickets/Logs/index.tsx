import { useState, useContext, useEffect, useCallback } from 'react';
import Switch from 'react-switch';
import Select from 'react-select';
import { Context } from '@script/_context';
import { CHANNELS_STYLES } from '@script/constants';
import axios from 'axios';
import Loading from '@component/loader';
import strings from '@script/locale';

const LOG_ACTIONS = [
    'created',
    'claimed',
    'unclaimed',
    'closed',
    'reopened',
    'locked',
    'unlocked',
    'deleted',
    'priority_changed',
    'transferred',
    'renamed',
    'permissions_changed',
    'transcript_generated',
];

function Logs() {
    const { guild, Toast } = useContext(Context);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [enabledActions, setEnabledActions] = useState<string[]>([]);
    const [logChannel, setLogChannel] = useState<string | null>(null);

    const fetchSettings = useCallback(async () => {
        if (!guild?.id) return;

        try {
            setLoading(true);
            const { data } = await axios.get(`/guilds/${guild.id}/ticket-logs/settings`);
            const settings = data.settings || data;
            setEnabledActions(settings.enabled_actions || []);
            setLogChannel(settings.log_channel || null);
        } catch (error) {
            console.error('Failed to fetch log settings:', error);
        } finally {
            setLoading(false);
        }
    }, [guild?.id]);

    useEffect(() => {
        if (guild?.id) {
            fetchSettings();
        }
    }, [guild?.id, fetchSettings]);

    const saveSettings = async (newEnabledActions: string[], newLogChannel: string | null) => {
        if (!guild?.id) return;

        setSaving(true);
        try {
            await axios.post(`/guilds/${guild.id}/ticket-logs/settings`, {
                enabled_actions: newEnabledActions,
                log_channel: newLogChannel,
            });
            Toast.fire({
                icon: 'success',
                title: 'Log settings saved',
            });
        } catch (error) {
            console.error('Failed to save log settings:', error);
            Toast.fire({
                icon: 'error',
                title: 'Failed to save settings',
            });
        } finally {
            setSaving(false);
        }
    };

    const handleToggle = (action: string) => (checked: boolean) => {
        const newEnabledActions = checked ? [...enabledActions, action] : enabledActions.filter((a) => a !== action);

        setEnabledActions(newEnabledActions);
        saveSettings(newEnabledActions, logChannel);
    };

    const handleChannelChange = (option: any) => {
        const newChannel = option?.value || null;
        setLogChannel(newChannel);
        saveSettings(enabledActions, newChannel);
    };

    const textChannels = guild?.channels?.filter((ch: any) => ch.type === 0 || ch.type === 5) || [];

    if (loading) {
        return <Loading type={'sm'} />;
    }

    return (
        <div>
            <h2 className="tw-mb-6 tw-font-normal">{strings.tickets_logs || 'Ticket Logs'}</h2>

            <div className="tw-mb-4 tw-rounded-xl tw-bg-grey-4 tw-p-6">
                <h3 className="tw-mb-4 tw-text-lg tw-font-medium tw-text-white">
                    {strings.tickets_log_channel || 'Log Channel'}
                </h3>
                <Select
                    value={
                        logChannel
                            ? textChannels.find((c: any) => c.id === logChannel)
                                ? {
                                      label: `#${textChannels.find((c: any) => c.id === logChannel).name}`,
                                      value: logChannel,
                                  }
                                : null
                            : null
                    }
                    onChange={handleChannelChange}
                    options={textChannels.map((channel: any) => ({
                        label: `#${channel.name}`,
                        value: channel.id,
                    }))}
                    classNamePrefix="formselect"
                    menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                    styles={CHANNELS_STYLES}
                    isClearable
                    placeholder={strings.tickets_select_log_channel || 'Select a channel for ticket logs'}
                    isDisabled={saving}
                />
            </div>

            <div className="tw-rounded-xl tw-bg-grey-4 tw-p-6">
                <h3 className="tw-mb-4 tw-text-lg tw-font-medium tw-text-white">
                    {strings.tickets_log_actions || 'Log Actions'}
                </h3>

                <div className="tw-flex tw-flex-col tw-gap-4">
                    {LOG_ACTIONS.map((action) => (
                        <div key={action} className="tw-flex tw-items-center tw-justify-between tw-py-2">
                            <label className="tw-cursor-pointer tw-capitalize tw-text-white">
                                {strings[`tickets_log_action_${action}`] || action.replace(/_/g, ' ')}
                            </label>

                            <Switch
                                checked={enabledActions.includes(action)}
                                onChange={handleToggle(action)}
                                onColor="#5865f2"
                                offColor="#4e5058"
                                height={24}
                                width={44}
                                uncheckedIcon={false}
                                checkedIcon={false}
                                boxShadow="0px 1px 3px rgba(0, 0, 0, 0.4)"
                                activeBoxShadow="0px 0px 1px 5px rgba(88, 101, 242, 0.2)"
                                disabled={saving}
                            />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

export default Logs;
