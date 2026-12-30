import React from 'react';
import Input from '@component/Input';
import Select from 'react-select';
import Switch from 'react-switch';
import { CountingComponent } from '@component/fields';
import { CHANNELS_STYLES } from '@script/constants';
import strings from '@script/locale';

interface BasicSettingsProps {
    values: any;
    errors: any;
    touched: any;
    setFieldValue: (field: string, value: any) => void;
    guild: any;
    activeSection: string[];
    toggleSection: (section: string) => void;
    panels?: any[];
    currentPanelId?: string;
}

function BasicSettings({
    values,
    errors,
    touched,
    setFieldValue,
    guild,
    activeSection,
    toggleSection,
    panels = [],
    currentPanelId,
}: BasicSettingsProps) {
    const availablePanels = panels.filter((p) => p.id !== currentPanelId);

    return (
        <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
            <div
                className="tw-flex tw-cursor-pointer tw-items-center tw-justify-between tw-border-0"
                onClick={() => toggleSection('basic')}
            >
                <span className="tw-flex-1 tw-text-sm">{strings.tickets_basic_settings || 'Basic Settings'}</span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="tw-h-5 tw-w-5 tw-transition-transform tw-duration-300"
                    style={{
                        transform: `rotate(${activeSection.includes('basic') ? '180deg' : '0deg'})`,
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
                    activeSection.includes('basic') ? 'tw-max-h-[1000px]' : 'tw-max-h-0'
                }`}
            >
                <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                <div className="tw-space-y-4">
                    <div className="tw-grid tw-grid-cols-2 tw-gap-4 md:tw-grid-cols-2">
                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_panel_name || 'Panel Name'}*
                            </label>
                            <Input
                                value={values.name}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    setFieldValue('name', e.target.value)
                                }
                                placeholder="e.g., General Support"
                                error={touched.name && errors.name}
                            />
                        </div>

                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_naming_scheme || 'Naming Scheme'}*
                            </label>
                            <Input
                                value={values.naming_scheme}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    setFieldValue('naming_scheme', e.target.value)
                                }
                                placeholder="ticket-{number}"
                                error={touched.naming_scheme && errors.naming_scheme}
                            />
                        </div>
                    </div>
                    <div className="tw-grid tw-grid-cols-2 tw-gap-4 sm:tw-grid-cols-1">
                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_user_ticket_limit || 'User Ticket Limit'}
                            </label>
                            <CountingComponent
                                value={values.user_limit}
                                onChange={(value: number) => setFieldValue('user_limit', value)}
                                min={1}
                                max={10}
                                className="full-width"
                                footer=""
                            />
                        </div>

                        <div>
                            <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                {strings.tickets_cooldown || 'Cooldown (seconds)'}
                            </label>
                            <CountingComponent
                                value={values.cooldown}
                                onChange={(value: number) => setFieldValue('cooldown', value)}
                                min={0}
                                max={3600}
                                className="full-width"
                                footer=""
                            />
                        </div>
                    </div>
                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_attached_panels || 'Attached Panels'}
                        </label>
                        <Select
                            value={
                                values.attached_panels
                                    ? values.attached_panels
                                          .map((panelId: string) => {
                                              const panel = availablePanels.find((p) => p.id === panelId);
                                              return panel ? { label: panel.name, value: panel.id } : null;
                                          })
                                          .filter(Boolean)
                                    : []
                            }
                            onChange={(options) =>
                                setFieldValue('attached_panels', options ? options.map((opt: any) => opt.value) : [])
                            }
                            options={availablePanels.map((panel) => ({
                                label: panel.name,
                                value: panel.id,
                            }))}
                            classNamePrefix="formselect"
                            menuPortalTarget={document.body}
                            styles={CHANNELS_STYLES}
                            isMulti
                            isClearable
                            placeholder={strings.tickets_attached_panels_select || 'Select panels to attach'}
                        />
                    </div>
                    <div className="flex tw-items-center tw-justify-between">
                        <label className="tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_enable_disable_panels || 'Enable/Disable Panel'}
                        </label>
                        <Switch
                            checked={values.enabled}
                            onChange={(checked) => setFieldValue('enabled', checked)}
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
    );
}

export default BasicSettings;
