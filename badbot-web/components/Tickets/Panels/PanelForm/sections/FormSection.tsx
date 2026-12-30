import React from 'react';
import Input from '@component/Input';
import Switch from 'react-switch';
import Select from 'react-select';
import { CountingComponent } from '@component/fields';
import strings from '@script/locale';

interface FormSectionProps {
    values: any;
    errors: any;
    touched: any;
    setFieldValue: (field: string, value: any) => void;
    activeSection: string[];
    toggleSection: (section: string) => void;
}

const getFieldStyles = () => [
    { value: 1, label: strings.tickets_form_fields_style_short || 'Short Text (Single-Line)' },
    { value: 2, label: strings.tickets_form_fields_style_long || 'Paragraph Text (Multi-Line)' },
];

function FormSection({ values, errors, touched, setFieldValue, activeSection, toggleSection }: FormSectionProps) {
    return (
        <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
            <div
                className="tw-flex tw-cursor-pointer tw-items-center tw-justify-between tw-border-0"
                onClick={() => toggleSection('form')}
            >
                <span className="tw-flex-1 tw-text-sm">{strings.tickets_form || 'Form Settings'}</span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="tw-h-5 tw-w-5 tw-transition-transform tw-duration-300"
                    style={{
                        transform: `rotate(${activeSection.includes('form') ? '180deg' : '0deg'})`,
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
                className={`tw-relative tw-transition-all tw-duration-300 ${
                    activeSection.includes('form')
                        ? 'tw-max-h-[2000px] tw-overflow-visible'
                        : 'tw-max-h-0 tw-overflow-hidden'
                }`}
            >
                <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                <div className="tw-space-y-4">
                    <div className="tw-flex tw-items-center tw-justify-between">
                        <label className="tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_form_require || 'Require Form'}
                        </label>
                        <Switch
                            checked={values.require_form || false}
                            onChange={(checked) => setFieldValue('require_form', checked)}
                            onColor="#5865f2"
                            offColor="#4e5058"
                            height={30}
                            uncheckedIcon={false}
                            checkedIcon={false}
                            boxShadow="0px 1px 5px rgba(0, 0, 0, 0.6)"
                        />
                    </div>

                    {values.require_form && (
                        <>
                            <div>
                                <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                    {strings.tickets_form_title || 'Form Title'}
                                </label>
                                <Input
                                    value={values.form_title || ''}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                        setFieldValue('form_title', e.target.value)
                                    }
                                    placeholder="Tell us more about your issue"
                                />
                            </div>
                            <div>
                                <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                    {strings.tickets_form_fields || 'Form Fields'}
                                </label>
                                <div className="tw-space-y-3">
                                    {(values.form_fields || []).map((field: any, index: number) => (
                                        <div
                                            key={index}
                                            className="tw-rounded-lg tw-border tw-border-grey-2 tw-bg-grey-3 tw-p-4"
                                        >
                                            <div className="tw-space-y-3">
                                                <div className="tw-grid tw-grid-cols-2 tw-gap-3">
                                                    <div>
                                                        <label className="tw-mb-1 tw-block tw-text-xs tw-text-grey-text3">
                                                            {strings.tickets_form_fields_label || 'Label'}*
                                                        </label>
                                                        <Input
                                                            value={field.label}
                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                                                const newFields = [...(values.form_fields || [])];
                                                                newFields[index] = {
                                                                    ...newFields[index],
                                                                    label: e.target.value,
                                                                };
                                                                setFieldValue('form_fields', newFields);
                                                            }}
                                                            placeholder="Field label"
                                                            error={
                                                                touched.form_fields?.[index]?.label &&
                                                                errors.form_fields?.[index]?.label
                                                            }
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="tw-mb-1 tw-block tw-text-xs tw-text-grey-text3">
                                                            {strings.tickets_form_fields_style || 'Field Style'}
                                                        </label>
                                                        <Select
                                                            value={getFieldStyles().find(
                                                                (s) => s.value === field.style,
                                                            )}
                                                            onChange={(option) => {
                                                                const newFields = [...(values.form_fields || [])];
                                                                newFields[index] = {
                                                                    ...newFields[index],
                                                                    style: option?.value,
                                                                };
                                                                setFieldValue('form_fields', newFields);
                                                            }}
                                                            options={getFieldStyles()}
                                                            classNamePrefix="formselect"
                                                            menuPortalTarget={document.body}
                                                        />
                                                    </div>
                                                </div>
                                                <div>
                                                    <label className="tw-mb-1 tw-block tw-text-xs tw-text-grey-text3">
                                                        {strings.tickets_form_fields_placeholder || 'Placeholder'}
                                                    </label>
                                                    <Input
                                                        value={field.placeholder || ''}
                                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                                            const newFields = [...(values.form_fields || [])];
                                                            newFields[index] = {
                                                                ...newFields[index],
                                                                placeholder: e.target.value,
                                                            };
                                                            setFieldValue('form_fields', newFields);
                                                        }}
                                                        placeholder="Placeholder text (optional)"
                                                    />
                                                </div>
                                                <div className="tw-grid tw-grid-cols-3 tw-items-end tw-gap-3">
                                                    <div>
                                                        <label className="tw-mb-1 tw-block tw-text-xs tw-text-grey-text3">
                                                            {strings.tickets_form_fields_min_lenght || 'Min Length'}
                                                        </label>
                                                        <CountingComponent
                                                            value={field.min_length || 0}
                                                            onChange={(value: number) => {
                                                                const newFields = [...(values.form_fields || [])];
                                                                newFields[index] = {
                                                                    ...newFields[index],
                                                                    min_length: value,
                                                                };
                                                                setFieldValue('form_fields', newFields);
                                                            }}
                                                            min={0}
                                                            max={1000}
                                                            className="full-width"
                                                            footer=""
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="tw-mb-1 tw-block tw-text-xs tw-text-grey-text3">
                                                            {strings.tickets_form_fields_max_lenght || 'Max Length'}
                                                        </label>
                                                        <CountingComponent
                                                            value={field.max_length || 100}
                                                            onChange={(value: number) => {
                                                                const newFields = [...(values.form_fields || [])];
                                                                newFields[index] = {
                                                                    ...newFields[index],
                                                                    max_length: value,
                                                                };
                                                                setFieldValue('form_fields', newFields);
                                                            }}
                                                            min={1}
                                                            max={1000}
                                                            className="full-width"
                                                            footer=""
                                                        />
                                                    </div>
                                                    <div className="tw-flex tw-items-center tw-justify-between tw-pb-2">
                                                        <label className="tw-text-xs tw-text-grey-text3">
                                                            {strings.tickets_form_fields_required || 'Required'}
                                                        </label>
                                                        <Switch
                                                            checked={field.required || false}
                                                            onChange={(checked) => {
                                                                const newFields = [...(values.form_fields || [])];
                                                                newFields[index] = {
                                                                    ...newFields[index],
                                                                    required: checked,
                                                                };
                                                                setFieldValue('form_fields', newFields);
                                                            }}
                                                            onColor="#5865f2"
                                                            offColor="#4e5058"
                                                            height={24}
                                                            width={44}
                                                            uncheckedIcon={false}
                                                            checkedIcon={false}
                                                            boxShadow="0px 1px 5px rgba(0, 0, 0, 0.6)"
                                                        />
                                                    </div>
                                                </div>
                                                <div className="tw-flex tw-justify-end">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const newFields = (values.form_fields || []).filter(
                                                                (_: any, i: number) => i !== index,
                                                            );
                                                            setFieldValue('form_fields', newFields);
                                                        }}
                                                        className="tw-btn tw-btn-icon tw-btn-danger tw-min-w-0 tw-px-2.5 tw-py-2"
                                                    >
                                                        <i className="fas fa-trash tw-text-sm"></i>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ))}

                                    <button
                                        type="button"
                                        onClick={() => {
                                            const newFields = [
                                                ...(values.form_fields || []),
                                                {
                                                    label: '',
                                                    style: 1,
                                                    placeholder: '',
                                                    min_length: 1,
                                                    max_length: 100,
                                                    required: false,
                                                },
                                            ];
                                            setFieldValue('form_fields', newFields);
                                        }}
                                        className="tw-w-full tw-rounded-lg tw-border tw-border-dashed tw-border-grey-2 tw-bg-grey-3 tw-py-2.5 tw-text-grey-text2 tw-transition-all hover:tw-bg-grey-2 hover:tw-text-white"
                                    >
                                        <svg
                                            className="tw-mr-2 tw-inline tw-h-4 tw-w-4"
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                        >
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M12 4v16m8-8H4"
                                            />
                                        </svg>
                                        {strings.tickets_form_fields_add || 'Add Field'}
                                    </button>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

export default FormSection;
