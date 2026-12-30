import { useState, useContext } from 'react';
import { Context } from '@script/_context';
import { useFormik } from 'formik';
import * as yup from 'yup';
import { INITIAL_EMBED_DATA, CHANNELS_STYLES } from '@script/constants';
import Modal from 'react-modal';
import Select from 'react-select';
import EasyEmbed from '@component/EasyEmbed';
import strings from '@script/locale';
import axios from 'axios';
import BasicSettings from './sections/BasicSettings';
import AppearanceSection from './sections/AppearanceSection';
import CategoriesSection from './sections/CategoriesSection';
import PermissionsSection from './sections/PermissionsSection';
import AutomationSection from './sections/AutomationSection';
import ClaimingSection from './sections/ClaimingSection';
import MessagesSection, { getMessageTypes } from './sections/MessagesSection';
import TranscriptsSection from './sections/TranscriptsSection';
import FormSection from './sections/FormSection';

const schema = yup.object().shape({
    name: yup.string().required('Panel name is required'),
    enabled: yup.boolean(),
    channel_id: yup.string().nullable(),
    category_open: yup.string().nullable(),
    category_closed: yup.string().nullable(),
    category_claimed: yup.string().nullable(),
    button_style: yup.number().min(1).max(4),
    button_label: yup.string().nullable(),
    button_emoji: yup.object().nullable(),
    use_dropdown: yup.boolean(),
    dropdown_placeholder: yup.string().nullable(),
    dropdown_options: yup.array(),
    staff_roles: yup.array().of(yup.string()),
    admin_roles: yup.array().of(yup.string()),
    blacklisted_roles: yup.array().of(yup.string()),
    whitelisted_roles: yup.array().of(yup.string()),
    allowed_roles: yup.array().of(yup.string()),
    ping_roles: yup.array().of(yup.string()),
    naming_scheme: yup.string().required('Naming scheme is required'),
    user_limit: yup.number().min(1).max(10),
    cooldown: yup.number().min(0).max(3600),
    require_topic: yup.boolean(),
    require_form: yup.boolean(),
    form_title: yup.string().nullable(),
    form_fields: yup.array(),
    auto_close_hours: yup.number().nullable(),
    auto_delete_hours: yup.number().nullable(),
    auto_pin_first: yup.boolean(),
    panel_embed: yup.object().nullable(),
    transcript_channel: yup.string().nullable(),
    transcript_format: yup.string().nullable(),
    claiming_enabled: yup.boolean(),
    claim_mode: yup.string().nullable(),
    greeting_message: yup.object().nullable(),
});

interface PanelFormProps {
    isNew?: boolean;
    panelData?: any;
    onCancel?: () => void;
    onSave?: (panel: any) => void;
    panels?: any[];
}

function PanelForm({ isNew = false, panelData, onCancel, onSave, panels = [] }: PanelFormProps) {
    const { guild, Toast } = useContext(Context);
    const [currentPanelData, setCurrentPanelData] = useState(panelData);
    const [saving, setSaving] = useState(false);
    const [activeSection, setActiveSection] = useState<string[]>(['basic', 'appearance', 'permissions', 'form']);
    const [activeMessageModal, setActiveMessageModal] = useState<string | null>(null);
    const [showSendDialog, setShowSendDialog] = useState(false);
    const [selectedChannel, setSelectedChannel] = useState<string | null>(null);
    const [sending, setSending] = useState(false);

    const handleSave = async () => {
        setSaving(true);
        try {
            let result;
            if (!currentPanelData?.id) {
                result = await axios.post(`/guilds/${guild.id}/ticket-panels`, values);
                setCurrentPanelData(result.data.panel);
            } else {
                result = await axios.put(`/guilds/${guild.id}/ticket-panels/${currentPanelData.id}`, values);
                setCurrentPanelData(result.data.panel);
            }

            Toast.fire({
                icon: 'success',
                title: currentPanelData?.id
                    ? strings.tickets_panel_updated || 'Panel updated successfully'
                    : strings.tickets_panel_created || 'Panel created successfully',
            });
        } catch (error) {
            console.error('Error saving panel:', error);
            Toast.fire({
                icon: 'error',
                title: strings.tickets_failed_save_panel || 'Failed to save panel',
            });
        } finally {
            setSaving(false);
        }
    };

    const handleDiscard = () => {
        resetForm({ values: currentPanelData || panelData });
        Toast.fire({
            icon: 'success',
            title: strings.tickets_changes_discarded || 'Changes discarded',
        });
    };

    const { values, errors, touched, setFieldValue, resetForm } = useFormik({
        enableReinitialize: true,
        validateOnChange: false,
        validateOnBlur: false,
        validateOnMount: false,
        initialValues: panelData || {
            name: '',
            enabled: true,
            channel_id: null,
            category_open: null,
            category_closed: null,
            category_claimed: null,
            button_style: 1,
            button_label: 'Create Ticket',
            button_emoji: null,
            use_dropdown: false,
            dropdown_placeholder: 'Select an option to create a ticket',
            dropdown_options: [],
            staff_roles: [],
            admin_roles: [],
            blacklisted_roles: [],
            whitelisted_roles: [],
            allowed_roles: [],
            ping_roles: [],
            naming_scheme: 'ticket-{number}',
            user_limit: 1,
            cooldown: 0,
            require_topic: false,
            require_form: false,
            form_title: '',
            form_fields: [],
            auto_close_hours: null,
            auto_delete_hours: null,
            auto_pin_first: true,
            panel_embed: INITIAL_EMBED_DATA,
            transcript_channel: null,
            transcript_format: 'html',
            claiming_enabled: true,
            claim_mode: 'toggle',
            greeting_message: INITIAL_EMBED_DATA,
            ticket_message: INITIAL_EMBED_DATA,
            open_message: INITIAL_EMBED_DATA,
            close_message: INITIAL_EMBED_DATA,
            claim_message: INITIAL_EMBED_DATA,
            unclaim_message: INITIAL_EMBED_DATA,
        },
        validationSchema: schema,
        onSubmit: () => {},
    });

    const toggleSection = (section: string) => {
        if (activeSection.includes(section)) {
            setActiveSection(activeSection.filter((s) => s !== section));
        } else {
            setActiveSection([...activeSection, section]);
        }
    };

    const handleSendMessage = async () => {
        if (!selectedChannel || !currentPanelData?.id) return;

        setSending(true);
        try {
            await axios.post(`/guilds/${guild.id}/ticket-panels/${currentPanelData.id}/send`, {
                channel_id: selectedChannel,
            });
            Toast.fire({
                icon: 'success',
                title: strings.tickets_panel_message_sent || 'Panel message sent successfully',
            });
            setShowSendDialog(false);
            setSelectedChannel(null);
        } catch (error) {
            console.error('Error sending message:', error);
            Toast.fire({
                icon: 'error',
                title: strings.tickets_failed_send_message || 'Failed to send panel message',
            });
        } finally {
            setSending(false);
        }
    };

    const textChannels = guild?.channels?.filter((ch: any) => ch.type === 0 || ch.type === 5) || [];

    return (
        <div>
            <div className="tw-mb-[35px] tw-mt-[10px] tw-flex tw-items-center tw-justify-between tw-border tw-border-x-0 tw-border-t-0 tw-border-solid tw-border-grey-2 tw-pb-[20px]">
                <div onClick={() => onCancel?.()} className="tw-flex tw-cursor-pointer tw-items-center">
                    <svg width="30" height="32" viewBox="0 0 30 32" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path
                            d="M16.5416 22.6L11.1083 17.1667C10.4666 16.525 10.4666 15.475 11.1083 14.8334L16.5416 9.40002"
                            stroke="#70707C"
                            strokeWidth="1.5"
                            strokeMiterlimit="10"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </svg>
                    <span className="tw-text-xl">
                        {isNew
                            ? strings.tickets_create_ticket_panel || 'Create Ticket Panel'
                            : strings.tickets_edit_panel || 'Edit Ticket Panel'}
                    </span>
                </div>

                <div className="tw-flex tw-items-center tw-gap-3">
                    <button type="button" onClick={handleDiscard} className="tw-btn">
                        {strings.tickets_discard || 'Discard'}
                    </button>
                    {currentPanelData?.id && (
                        <button
                            type="button"
                            onClick={() => setShowSendDialog(true)}
                            className="tw-cursor-pointer tw-rounded tw-border-none tw-bg-[#5865f2] tw-px-4 tw-py-2 tw-text-sm tw-text-white tw-transition-colors hover:tw-bg-[#4752c4]"
                        >
                            {strings.tickets_send_message || 'Send Message'}
                        </button>
                    )}
                    <button type="button" onClick={handleSave} disabled={saving} className="tw-btn-primary tw-btn-icon">
                        {saving ? (
                            <>
                                <span>{strings.tickets_saving || 'Saving...'}</span>
                                <svg
                                    className="tw--ml-1 tw--mr-2 tw-h-4 tw-w-4 tw-animate-spin tw-text-white"
                                    xmlns="http://www.w3.org/2000/svg"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                >
                                    <circle
                                        className="tw-opacity-25"
                                        cx="12"
                                        cy="12"
                                        r="10"
                                        stroke="currentColor"
                                        strokeWidth="4"
                                    />
                                    <path
                                        className="tw-opacity-75"
                                        fill="currentColor"
                                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                                    />
                                </svg>
                            </>
                        ) : (
                            <span>{strings.tickets_save_changes || 'Save Changes'}</span>
                        )}
                    </button>
                </div>
            </div>

            <form
                id="panel-form"
                onSubmit={(e) => {
                    e.preventDefault();
                    handleSave();
                }}
                className="tw-flex tw-flex-col tw-gap-4"
            >
                <BasicSettings
                    values={values}
                    errors={errors}
                    touched={touched}
                    setFieldValue={setFieldValue}
                    guild={guild}
                    activeSection={activeSection}
                    toggleSection={toggleSection}
                    panels={panels}
                    currentPanelId={currentPanelData?.id}
                />

                <AppearanceSection
                    values={values}
                    errors={errors}
                    touched={touched}
                    setFieldValue={setFieldValue}
                    activeSection={activeSection}
                    toggleSection={toggleSection}
                />

                <CategoriesSection
                    values={values}
                    setFieldValue={setFieldValue}
                    guild={guild}
                    activeSection={activeSection}
                    toggleSection={toggleSection}
                />

                <PermissionsSection
                    values={values}
                    setFieldValue={setFieldValue}
                    guild={guild}
                    activeSection={activeSection}
                    toggleSection={toggleSection}
                />

                <AutomationSection
                    values={values}
                    setFieldValue={setFieldValue}
                    activeSection={activeSection}
                    toggleSection={toggleSection}
                />

                <FormSection
                    values={values}
                    errors={errors}
                    touched={touched}
                    setFieldValue={setFieldValue}
                    activeSection={activeSection}
                    toggleSection={toggleSection}
                />

                <ClaimingSection
                    values={values}
                    setFieldValue={setFieldValue}
                    activeSection={activeSection}
                    toggleSection={toggleSection}
                />

                <MessagesSection
                    activeSection={activeSection}
                    toggleSection={toggleSection}
                    setActiveMessageModal={setActiveMessageModal}
                />

                <TranscriptsSection
                    values={values}
                    setFieldValue={setFieldValue}
                    guild={guild}
                    activeSection={activeSection}
                    toggleSection={toggleSection}
                />
            </form>
            {getMessageTypes().map((msgType) => (
                <Modal
                    key={msgType.key}
                    isOpen={activeMessageModal === msgType.key}
                    onRequestClose={() => setActiveMessageModal(null)}
                    className="tw-mx-auto tw-mt-10 tw-max-h-[85vh] tw-w-[700px] tw-overflow-y-auto tw-rounded-lg tw-border tw-border-grey-2 tw-bg-grey-4 tw-p-6"
                    overlayClassName="tw-fixed tw-inset-0 tw-bg-black tw-bg-opacity-50 tw-flex tw-items-start tw-justify-center tw-z-50"
                    ariaHideApp={false}
                    parentSelector={() => document.getElementById('main') || document.body}
                >
                    <div className="tw-mb-4">
                        <h3 className="tw-mb-4 tw-text-lg tw-font-medium tw-text-white">{msgType.label}</h3>
                    </div>
                    <div className="tw-mb-4">
                        <EasyEmbed
                            value={values[msgType.key] || INITIAL_EMBED_DATA}
                            onChange={(newValue: any) => setFieldValue(msgType.key, newValue)}
                            errors={{}}
                            containerClassNames=""
                        />
                    </div>
                    <div className="tw-flex tw-justify-end tw-gap-2">
                        <button
                            type="button"
                            onClick={() => setActiveMessageModal(null)}
                            className="tw-cursor-pointer tw-rounded tw-border-none tw-bg-grey-2 tw-px-4 tw-py-2 tw-text-sm tw-text-white tw-transition-colors hover:tw-bg-grey-1"
                        >
                            {strings.cancel}
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveMessageModal(null)}
                            className="tw-cursor-pointer tw-rounded tw-border-none tw-bg-[#5865f2] tw-px-4 tw-py-2 tw-text-sm tw-text-white tw-transition-colors hover:tw-bg-[#4752c4]"
                        >
                            {strings.save}
                        </button>
                    </div>
                </Modal>
            ))}

            {/* Send New Message Dialog */}
            <Modal
                isOpen={showSendDialog}
                onRequestClose={() => setShowSendDialog(false)}
                className="tw-mx-auto tw-mt-20 tw-w-[500px] tw-rounded-lg tw-border tw-border-grey-2 tw-bg-grey-4 tw-p-6"
                overlayClassName="tw-fixed tw-inset-0 tw-bg-black tw-bg-opacity-50 tw-flex tw-items-start tw-justify-center tw-z-50"
                ariaHideApp={false}
                parentSelector={() => document.getElementById('main') || document.body}
            >
                <div className="tw-mb-4">
                    <h3 className="tw-mb-4 tw-text-lg tw-font-medium tw-text-white">
                        {strings.tickets_send_panel_message || 'Send Panel Message'}
                    </h3>
                    <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                        {strings.tickets_select_channel || 'Select Channel'}
                    </label>
                    <Select
                        value={
                            selectedChannel
                                ? textChannels.find((c) => c.id === selectedChannel)
                                    ? {
                                          label: `#${textChannels.find((c) => c.id === selectedChannel).name}`,
                                          value: selectedChannel,
                                      }
                                    : null
                                : null
                        }
                        onChange={(option) => setSelectedChannel(option?.value || null)}
                        options={textChannels.map((channel: any) => ({
                            label: `#${channel.name}`,
                            value: channel.id,
                        }))}
                        classNamePrefix="formselect"
                        menuPortalTarget={document.body}
                        styles={CHANNELS_STYLES}
                        isClearable
                        placeholder={
                            strings.tickets_select_channel_placeholder || 'Select channel to send panel message'
                        }
                    />
                </div>

                <div className="tw-flex tw-justify-end tw-gap-2">
                    <button
                        type="button"
                        onClick={() => setShowSendDialog(false)}
                        className="tw-cursor-pointer tw-rounded tw-border-none tw-bg-grey-2 tw-px-4 tw-py-2 tw-text-sm tw-text-white tw-transition-colors hover:tw-bg-grey-1"
                    >
                        {strings.cancel || 'Cancel'}
                    </button>
                    <button
                        type="button"
                        onClick={handleSendMessage}
                        disabled={!selectedChannel || sending}
                        className="tw-flex tw-cursor-pointer tw-items-center tw-gap-2 tw-rounded tw-border-none tw-bg-[#5865f2] tw-px-4 tw-py-2 tw-text-sm tw-text-white tw-transition-colors hover:tw-bg-[#4752c4] disabled:tw-cursor-not-allowed disabled:tw-opacity-50"
                    >
                        {sending ? (
                            <>
                                <svg className="tw-h-4 tw-w-4 tw-animate-spin" fill="none" viewBox="0 0 24 24">
                                    <circle
                                        className="tw-opacity-25"
                                        cx="12"
                                        cy="12"
                                        r="10"
                                        stroke="currentColor"
                                        strokeWidth="4"
                                    />
                                    <path
                                        className="tw-opacity-75"
                                        fill="currentColor"
                                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                                    />
                                </svg>
                                {strings.tickets_sending || 'Sending...'}
                            </>
                        ) : (
                            strings.tickets_send || 'Send'
                        )}
                    </button>
                </div>
            </Modal>
        </div>
    );
}

export default PanelForm;
