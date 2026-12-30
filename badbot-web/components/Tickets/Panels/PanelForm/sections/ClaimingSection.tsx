import React from 'react';
import Select from 'react-select';
import Switch from 'react-switch';
import strings from '@script/locale';

interface ClaimingSectionProps {
    values: any;
    setFieldValue: (field: string, value: any) => void;
    activeSection: string[];
    toggleSection: (section: string) => void;
}

const getClaimModes = () => [
    { value: 'toggle', label: strings.tickets_claiming_mode_toggle || 'Toggle (Must unclaim first)' },
    { value: 'reassign', label: strings.tickets_claiming_mode_reassign || 'Reassign (Can claim from others)' },
];

function ClaimingSection({ values, setFieldValue, activeSection, toggleSection }: ClaimingSectionProps) {
    return (
        <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
            <div
                className="tw-flex tw-cursor-pointer tw-items-center tw-justify-between tw-border-0"
                onClick={() => toggleSection('claiming')}
            >
                <span className="tw-flex-1 tw-text-sm">{strings.tickets_claiming || 'Claiming Settings'}</span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="tw-h-5 tw-w-5 tw-transition-transform tw-duration-300"
                    style={{
                        transform: `rotate(${activeSection.includes('claiming') ? '180deg' : '0deg'})`,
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
                    activeSection.includes('claiming') ? 'tw-max-h-[500px]' : 'tw-max-h-0'
                }`}
            >
                <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                <div className="tw-space-y-4">
                    <div className="tw-grid tw-grid-cols-2 tw-gap-4 sm:tw-grid-cols-1">
                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_claiming_enable || 'Enable Claiming'}
                            </label>
                            <Switch
                                checked={values.claiming_enabled}
                                onChange={(checked) => setFieldValue('claiming_enabled', checked)}
                                onColor="#5865f2"
                                offColor="#4e5058"
                                height={30}
                                uncheckedIcon={false}
                                checkedIcon={false}
                                boxShadow="0px 1px 5px rgba(0, 0, 0, 0.6)"
                            />
                        </div>

                        {values.claiming_enabled && (
                            <div>
                                <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                    {strings.tickets_claiming_mode || 'Claim Mode'}
                                </label>
                                <Select
                                    value={getClaimModes().find((m) => m.value === values.claim_mode)}
                                    onChange={(option) => setFieldValue('claim_mode', option?.value)}
                                    options={getClaimModes()}
                                    classNamePrefix="formselect"
                                    menuPortalTarget={document.body}
                                />
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default ClaimingSection;
