import React from 'react';
import Switch from 'react-switch';
import { CountingComponent } from '@component/fields';
import strings from '@script/locale';

interface AutomationSectionProps {
    values: any;
    setFieldValue: (field: string, value: any) => void;
    activeSection: string[];
    toggleSection: (section: string) => void;
}

function AutomationSection({ values, setFieldValue, activeSection, toggleSection }: AutomationSectionProps) {
    return (
        <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
            <div
                className="tw-flex tw-cursor-pointer tw-items-center tw-justify-between tw-border-0"
                onClick={() => toggleSection('automation')}
            >
                <span className="tw-flex-1 tw-text-sm">{strings.tickets_automation || 'Automation'}</span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="tw-h-5 tw-w-5 tw-transition-transform tw-duration-300"
                    style={{
                        transform: `rotate(${activeSection.includes('automation') ? '180deg' : '0deg'})`,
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
                    activeSection.includes('automation') ? 'tw-max-h-[1000px]' : 'tw-max-h-0'
                }`}
            >
                <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                <div className="tw-grid tw-grid-cols-1 tw-gap-4">
                    <div className="tw-grid tw-grid-cols-2 tw-gap-4 sm:tw-grid-cols-1">
                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_automation_close || 'Auto-close After (hours)'}
                            </label>
                            <CountingComponent
                                value={values.auto_close_hours || 0}
                                onChange={(value: number) => setFieldValue('auto_close_hours', value || null)}
                                min={0}
                                max={720}
                                className="full-width"
                                footer=""
                            />
                        </div>

                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_automation_delete || 'Auto-delete After (hours)'}
                            </label>
                            <CountingComponent
                                value={values.auto_delete_hours || 0}
                                onChange={(value: number) => setFieldValue('auto_delete_hours', value || null)}
                                min={0}
                                max={720}
                                className="full-width"
                                footer=""
                            />
                        </div>
                    </div>

                    <div className="tw-grid tw-grid-cols-2 tw-gap-4 sm:tw-grid-cols-1">
                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_automation_pin || 'Auto-pin First Message'}
                            </label>
                            <Switch
                                checked={values.auto_pin_first}
                                onChange={(checked) => setFieldValue('auto_pin_first', checked)}
                                onColor="#5865f2"
                                offColor="#4e5058"
                                height={30}
                                uncheckedIcon={false}
                                checkedIcon={false}
                                boxShadow="0px 1px 5px rgba(0, 0, 0, 0.6)"
                            />
                        </div>

                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_automation_topic || 'Require Topic'}
                            </label>
                            <Switch
                                checked={values.require_topic}
                                onChange={(checked) => setFieldValue('require_topic', checked)}
                                onColor="#5865f2"
                                offColor="#4e5058"
                                height={30}
                                uncheckedIcon={false}
                                checkedIcon={false}
                                boxShadow="0px 1px 5px rgba(0, 0, 0, 0.6)"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default AutomationSection;
