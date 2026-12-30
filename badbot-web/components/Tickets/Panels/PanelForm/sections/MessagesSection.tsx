import React from 'react';
import { InfoCircle, MessageText, TicketStar, TickSquare, Lock1, UserTick, UserRemove } from 'iconsax-react';
import strings from '@script/locale';

interface MessagesSectionProps {
    activeSection: string[];
    toggleSection: (section: string) => void;
    setActiveMessageModal: (key: string) => void;
}

const messageTypesConfig = [
    {
        key: 'greeting_message',
        labelKey: 'tickets_greeting_message',
        labelFallback: 'Greeting Message',
        Icon: MessageText,
        descKey: 'tickets_greeting_message_desc',
        descFallback: 'Message when ticket opens',
    },
    {
        key: 'ticket_message',
        labelKey: 'tickets_ticket_message',
        labelFallback: 'Ticket Message',
        Icon: TicketStar,
        descKey: 'tickets_ticket_message_desc',
        descFallback: 'Main message in ticket channel',
    },
    {
        key: 'open_message',
        labelKey: 'tickets_open_message',
        labelFallback: 'Open Message',
        Icon: TickSquare,
        descKey: 'tickets_open_message_desc',
        descFallback: 'Message when ticket is created',
    },
    {
        key: 'close_message',
        labelKey: 'tickets_close_message',
        labelFallback: 'Close Message',
        Icon: Lock1,
        descKey: 'tickets_close_message_desc',
        descFallback: 'Message when ticket is closed',
    },
    {
        key: 'claim_message',
        labelKey: 'tickets_claim_message',
        labelFallback: 'Claim Message',
        Icon: UserTick,
        descKey: 'tickets_claim_message_desc',
        descFallback: 'Message when ticket is claimed',
    },
    {
        key: 'unclaim_message',
        labelKey: 'tickets_unclaim_message',
        labelFallback: 'Unclaim Message',
        Icon: UserRemove,
        descKey: 'tickets_unclaim_message_desc',
        descFallback: 'Message when ticket is unclaimed',
    },
];

export const getMessageTypes = () =>
    messageTypesConfig.map((m) => ({
        key: m.key,
        label: (strings as any)[m.labelKey] || m.labelFallback,
        Icon: m.Icon,
        description: (strings as any)[m.descKey] || m.descFallback,
    }));

function MessagesSection({ activeSection, toggleSection, setActiveMessageModal }: MessagesSectionProps) {
    const messageTypes = getMessageTypes();
    return (
        <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
            <div
                className="tw-flex tw-cursor-pointer tw-items-center tw-justify-between tw-border-0"
                onClick={() => toggleSection('messages')}
            >
                <span className="tw-flex-1 tw-text-sm">{strings.tickets_panel_messages || 'Panel Messages'}</span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="tw-h-5 tw-w-5 tw-transition-transform tw-duration-300"
                    style={{
                        transform: `rotate(${activeSection.includes('messages') ? '180deg' : '0deg'})`,
                    }}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
            </div>
            <div
                className={`tw-overflow-hidden tw-transition-all tw-duration-300 ${
                    activeSection.includes('messages') ? 'tw-max-h-[1000px]' : 'tw-max-h-0'
                }`}
            >
                <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                <div className="tw-space-y-4">
                    <div className="tw-grid tw-grid-cols-3 tw-gap-3 sm:tw-grid-cols-1">
                        {messageTypes.map((msgType) => (
                            <div
                                key={msgType.key}
                                onClick={() => setActiveMessageModal(msgType.key)}
                                className="tw-group tw-flex tw-cursor-pointer tw-items-center tw-gap-3 tw-rounded-lg tw-bg-grey-2/50 tw-p-4 tw-transition-colors tw-duration-200 hover:tw-bg-grey-2/70"
                            >
                                <div className="group-hover:tw-bg-primary/20 tw-flex tw-h-10 tw-w-10 tw-items-center tw-justify-center tw-rounded-lg tw-bg-grey-2 tw-transition-colors">
                                    <msgType.Icon
                                        size="20"
                                        className="group-hover:tw-text-primary tw-text-white/70 tw-transition-colors"
                                        variant="Bold"
                                    />
                                </div>
                                <div className="tw-flex-1">
                                    <div className="group-hover:tw-text-primary tw-text-sm tw-font-medium tw-text-white tw-transition-colors">
                                        {msgType.label}
                                    </div>
                                    <div className="tw-mt-0.5 tw-text-xs tw-text-grey-text3">{msgType.description}</div>
                                </div>
                                <div className="group-hover:tw-text-primary tw-text-grey-text2 tw-transition-colors">
                                    <svg
                                        width="16"
                                        height="16"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        xmlns="http://www.w3.org/2000/svg"
                                    >
                                        <path
                                            d="M9 18l6-6-6-6"
                                            stroke="currentColor"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        />
                                    </svg>
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="tw-mt-3 tw-rounded-lg tw-border tw-border-grey-2 tw-bg-grey-2/30 tw-p-3">
                        <div className="tw-flex tw-items-start tw-gap-2">
                            <InfoCircle size="16" className="tw-text-primary tw-mt-0.5" />
                            <div className="tw-text-xs tw-text-grey-text2">
                                <div className="tw-mb-1 tw-font-medium tw-text-grey-text1">
                                    {strings.tickets_available_variables || 'Available Variables:'}
                                </div>
                                <code className="tw-text-primary">[user]</code> - User mention,{' '}
                                <code className="tw-text-primary">[username]</code> - Username,{' '}
                                <code className="tw-text-primary">[ticket]</code> - Ticket number,{' '}
                                <code className="tw-text-primary">[channel]</code> - Channel mention,{' '}
                                <code className="tw-text-primary">[topic]</code> - User topic
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default MessagesSection;
