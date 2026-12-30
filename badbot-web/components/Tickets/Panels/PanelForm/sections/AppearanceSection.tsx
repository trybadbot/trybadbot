import React, { useState } from 'react';
import Input from '@component/Input';
import Select from 'react-select';
import EmojiPicker from '@component/emoji-picker';
import Emoji from '@component/emoji-picker/Emoji';
import strings from '@script/locale';

interface AppearanceSectionProps {
    values: any;
    errors: any;
    touched: any;
    setFieldValue: (field: string, value: any) => void;
    activeSection: string[];
    toggleSection: (section: string) => void;
}

const getButtonStyles = () => [
    { value: 1, label: strings.tickets_button_style_primary || 'Primary (Blue)', color: '#5865f2' },
    { value: 2, label: strings.tickets_button_style_secondary || 'Secondary (Gray)', color: '#4e5058' },
    { value: 3, label: strings.tickets_button_style_success || 'Success (Green)', color: '#3ba55d' },
    { value: 4, label: strings.tickets_button_style_danger || 'Danger (Red)', color: '#ed4245' },
];

function AppearanceSection({
    values,
    errors,
    touched,
    setFieldValue,
    activeSection,
    toggleSection,
}: AppearanceSectionProps) {
    const [interactionType, setInteractionType] = useState(values.use_dropdown ? 'dropdown' : 'button');
    return (
        <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
            <div
                className="tw-flex tw-cursor-pointer tw-items-center tw-justify-between tw-border-0"
                onClick={() => toggleSection('appearance')}
            >
                <span className="tw-flex-1 tw-text-sm">{strings.tickets_appearance || 'Appearance'}</span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="tw-h-5 tw-w-5 tw-transition-transform tw-duration-300"
                    style={{
                        transform: `rotate(${activeSection.includes('appearance') ? '180deg' : '0deg'})`,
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
                    activeSection.includes('appearance')
                        ? 'tw-max-h-[2000px] tw-overflow-visible'
                        : 'tw-max-h-0 tw-overflow-hidden'
                }`}
            >
                <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                <div className="tw-space-y-4">
                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_interaction_type || 'Interaction Type'}
                        </label>
                        <ul
                            className="tw-m-0 tw-flex tw-w-fit tw-list-none tw-gap-2 tw-overflow-hidden tw-rounded-xl tw-bg-grey-4 tw-p-2 md:tw-w-fit sm:tw-w-full"
                            role="tablist"
                        >
                            <li className="tw-flex-initial md:tw-flex-initial sm:tw-flex-1" role="presentation">
                                <button
                                    type="button"
                                    className={`tw-w-full tw-rounded-lg tw-border-none tw-px-4 tw-py-2 tw-text-white tw-transition-all tw-duration-200 ${
                                        interactionType === 'button'
                                            ? 'tw-bg-[#5865f2]'
                                            : 'tw-bg-grey-2 hover:tw-bg-grey-2/70'
                                    }`}
                                    onClick={() => {
                                        setInteractionType('button');
                                        setFieldValue('use_dropdown', false);
                                    }}
                                    role="tab"
                                    aria-selected={interactionType === 'button'}
                                >
                                    {strings.tickets_button || 'Button'}
                                </button>
                            </li>
                            <li className="tw-flex-initial md:tw-flex-initial sm:tw-flex-1" role="presentation">
                                <button
                                    type="button"
                                    className={`tw-w-full tw-rounded-lg tw-border-none tw-px-4 tw-py-2 tw-text-white tw-transition-all tw-duration-200 ${
                                        interactionType === 'dropdown'
                                            ? 'tw-bg-[#5865f2]'
                                            : 'tw-bg-grey-2 hover:tw-bg-grey-2/70'
                                    }`}
                                    onClick={() => {
                                        setInteractionType('dropdown');
                                        setFieldValue('use_dropdown', true);
                                    }}
                                    role="tab"
                                    aria-selected={interactionType === 'dropdown'}
                                >
                                    {strings.tickets_dropdown || 'Dropdown'}
                                </button>
                            </li>
                        </ul>
                    </div>
                    {interactionType === 'button' && (
                        <>
                            <div className="tw-flex tw-gap-3">
                                <div className="tw-flex-shrink-0">
                                    <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                        {strings.tickets_emoji || 'Emoji'}
                                    </label>
                                    <div className="tw-relative">
                                        {values.button_emoji && (
                                            <button
                                                type="button"
                                                onClick={() => setFieldValue('button_emoji', null)}
                                                className="tw-absolute -tw-right-1.5 -tw-top-1.5 tw-z-10 tw-flex tw-h-4 tw-w-4 tw-items-center tw-justify-center tw-rounded-full tw-border-none tw-bg-grey-1 tw-text-grey-text3 tw-transition-all hover:tw-border-red-500 hover:tw-bg-red-500 hover:tw-text-white"
                                            >
                                                <i className="fas fa-times tw-text-[10px]"></i>
                                            </button>
                                        )}
                                        <EmojiPicker
                                            onClick={(emoji: any) => setFieldValue('button_emoji', emoji)}
                                            customEmojiPickerContainerClassName="!tw-z-[9999]"
                                            emojiPickerContainerClassName="!tw-w-[350px]"
                                            childrenClassName=""
                                        >
                                            <div className="tw-flex tw-h-10 tw-w-10 tw-cursor-pointer tw-items-center tw-justify-center tw-rounded tw-border tw-border-grey-1 tw-bg-grey-2 tw-transition-colors hover:tw-bg-grey-2/70">
                                                {values.button_emoji ? (
                                                    <Emoji
                                                        emoji={values.button_emoji}
                                                        size="1.2rem"
                                                        onClick={() => {}}
                                                        onMouseEnter={() => {}}
                                                        className=""
                                                    />
                                                ) : (
                                                    <svg
                                                        className="tw-h-4 tw-w-4 tw-text-grey-text3"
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
                                                )}
                                            </div>
                                        </EmojiPicker>
                                    </div>
                                </div>

                                <div className="tw-grid tw-flex-1 tw-grid-cols-2 tw-gap-3 sm:tw-grid-cols-1">
                                    <div>
                                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                            {strings.tickets_button_style || 'Button Style'}
                                        </label>
                                        <Select
                                            value={getButtonStyles().find((s) => s.value === values.button_style)}
                                            onChange={(option) => setFieldValue('button_style', option?.value)}
                                            options={getButtonStyles()}
                                            classNamePrefix="formselect"
                                            menuPortalTarget={document.body}
                                            formatOptionLabel={(option) => (
                                                <div className="tw-flex tw-items-center tw-gap-2">
                                                    <div
                                                        className="tw-h-4 tw-w-4 tw-rounded"
                                                        style={{ backgroundColor: option.color }}
                                                    />
                                                    <span>{option.label}</span>
                                                </div>
                                            )}
                                        />
                                    </div>

                                    <div>
                                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                            {strings.tickets_button_label || 'Button Label'}*
                                        </label>
                                        <Input
                                            value={values.button_label}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                                setFieldValue('button_label', e.target.value)
                                            }
                                            placeholder="Create Ticket"
                                            error={touched.button_label && errors.button_label}
                                        />
                                    </div>
                                </div>
                            </div>
                        </>
                    )}
                    {interactionType === 'dropdown' && (
                        <div className="tw-space-y-4">
                            <div>
                                <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                    {strings.tickets_dropdown_placeholder || 'Dropdown Placeholder'}*
                                </label>
                                <Input
                                    value={values.dropdown_placeholder || ''}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                        setFieldValue('dropdown_placeholder', e.target.value)
                                    }
                                    placeholder="Select an option to create a ticket"
                                />
                            </div>

                            <div>
                                <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                                    {strings.tickets_dropdown_option || 'Dropdown Option'}
                                </label>
                                <div className="tw-space-y-3">
                                    {(() => {
                                        const option = (values.dropdown_options || [])[0] || {
                                            label: '',
                                            description: '',
                                            emoji: null,
                                        };
                                        return (
                                            <div className="tw-rounded-lg tw-border tw-border-grey-2 tw-bg-grey-3 tw-p-4">
                                                <div className="tw-grid tw-grid-cols-[auto_1fr_1fr] tw-items-start tw-gap-3">
                                                    <div>
                                                        <label className="tw-mb-1 tw-block tw-text-xs tw-text-grey-text3">
                                                            {strings.tickets_emoji || 'Emoji'}
                                                        </label>
                                                        <div className="tw-relative">
                                                            {option.emoji && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setFieldValue('dropdown_options', [
                                                                            { ...option, emoji: null },
                                                                        ]);
                                                                    }}
                                                                    className="tw-absolute -tw-right-1.5 -tw-top-1.5 tw-z-10 tw-flex tw-h-4 tw-w-4 tw-items-center tw-justify-center tw-rounded-full tw-border-none tw-bg-grey-1 tw-text-grey-text3 tw-transition-all hover:tw-border-red-500 hover:tw-bg-red-500 hover:tw-text-white"
                                                                >
                                                                    <i className="fas fa-times tw-text-[8px]"></i>
                                                                </button>
                                                            )}
                                                            <EmojiPicker
                                                                onClick={(emoji: any) => {
                                                                    setFieldValue('dropdown_options', [
                                                                        { ...option, emoji },
                                                                    ]);
                                                                }}
                                                                customEmojiPickerContainerClassName="!tw-z-[9999]"
                                                                emojiPickerContainerClassName="!tw-w-[350px]"
                                                                childrenClassName=""
                                                            >
                                                                <div className="tw-flex tw-h-10 tw-w-10 tw-cursor-pointer tw-items-center tw-justify-center tw-rounded tw-border tw-border-grey-1 tw-bg-grey-2 tw-transition-colors hover:tw-bg-grey-2/70">
                                                                    {option.emoji ? (
                                                                        <Emoji
                                                                            emoji={option.emoji}
                                                                            size="1.2rem"
                                                                            onClick={() => {}}
                                                                            onMouseEnter={() => {}}
                                                                            className=""
                                                                        />
                                                                    ) : (
                                                                        <svg
                                                                            className="tw-h-4 tw-w-4 tw-text-grey-text3"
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
                                                                    )}
                                                                </div>
                                                            </EmojiPicker>
                                                        </div>
                                                    </div>
                                                    <div>
                                                        <label className="tw-mb-1 tw-block tw-text-xs tw-text-grey-text3">
                                                            {strings.tickets_label || 'Label'}*
                                                        </label>
                                                        <Input
                                                            value={option.label}
                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                                                setFieldValue('dropdown_options', [
                                                                    { ...option, label: e.target.value },
                                                                ]);
                                                            }}
                                                            placeholder="Option label"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="tw-mb-1 tw-block tw-text-xs tw-text-grey-text3">
                                                            {strings.tickets_description || 'Description'}
                                                        </label>
                                                        <Input
                                                            value={option.description || ''}
                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                                                setFieldValue('dropdown_options', [
                                                                    { ...option, description: e.target.value },
                                                                ]);
                                                            }}
                                                            placeholder="Optional description"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default AppearanceSection;
