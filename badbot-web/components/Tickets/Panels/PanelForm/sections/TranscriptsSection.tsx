import React from 'react';
import Select from 'react-select';
import { CHANNELS_STYLES } from '@script/constants';
import strings from '@script/locale';

interface TranscriptsSectionProps {
    values: any;
    setFieldValue: (field: string, value: any) => void;
    guild: any;
    activeSection: string[];
    toggleSection: (section: string) => void;
}

function TranscriptsSection({ values, setFieldValue, guild, activeSection, toggleSection }: TranscriptsSectionProps) {
    const transcriptFormats = [
        { value: 'html', label: strings.tickets_transcript_format_html || 'HTML (Discord Style)' },
        { value: 'json', label: strings.tickets_transcript_format_json || 'JSON (Structured Data)' },
        { value: 'text', label: strings.tickets_transcript_format_text || 'Plain Text' },
    ];
    const textChannels = guild?.channels?.filter((ch: any) => ch.type === 0 || ch.type === 5) || [];

    return (
        <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
            <div
                className="tw-flex tw-cursor-pointer tw-items-center tw-justify-between tw-border-0"
                onClick={() => toggleSection('transcripts')}
            >
                <span className="tw-flex-1 tw-text-sm">{strings.tickets_transcripts || 'Transcripts'}</span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="tw-h-5 tw-w-5 tw-transition-transform tw-duration-300"
                    style={{
                        transform: `rotate(${activeSection.includes('transcripts') ? '180deg' : '0deg'})`,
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
                    activeSection.includes('transcripts') ? 'tw-max-h-[500px]' : 'tw-max-h-0'
                }`}
            >
                <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                <div className="tw-space-y-4">
                    <div className="tw-grid tw-grid-cols-2 tw-gap-4 sm:tw-grid-cols-1">
                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_transcript_channel || 'Transcript Channel'}
                            </label>
                            <Select
                                value={
                                    values.transcript_channel
                                        ? textChannels.find((c) => c.id === values.transcript_channel)
                                            ? {
                                                  label: `#${
                                                      textChannels.find((c) => c.id === values.transcript_channel).name
                                                  }`,
                                                  value: values.transcript_channel,
                                              }
                                            : null
                                        : null
                                }
                                onChange={(option) => setFieldValue('transcript_channel', option?.value || null)}
                                options={textChannels.map((channel) => ({
                                    label: `#${channel.name}`,
                                    value: channel.id,
                                }))}
                                classNamePrefix="formselect"
                                menuPortalTarget={document.body}
                                styles={CHANNELS_STYLES}
                                isClearable
                                placeholder={strings.tickets_select_a_channel || 'Select a channel'}
                            />
                        </div>

                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_transcript_format || 'Transcript Format'}
                            </label>
                            <Select
                                value={transcriptFormats.find((f) => f.value === values.transcript_format)}
                                onChange={(option) => setFieldValue('transcript_format', option?.value)}
                                options={transcriptFormats}
                                classNamePrefix="formselect"
                                menuPortalTarget={document.body}
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default TranscriptsSection;
