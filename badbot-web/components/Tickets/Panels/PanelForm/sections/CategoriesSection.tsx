import React from 'react';
import Select from 'react-select';
import { CHANNELS_STYLES } from '@script/constants';
import strings from '@script/locale';

interface CategoriesSectionProps {
    values: any;
    setFieldValue: (field: string, value: any) => void;
    guild: any;
    activeSection: string[];
    toggleSection: (section: string) => void;
}

function CategoriesSection({ values, setFieldValue, guild, activeSection, toggleSection }: CategoriesSectionProps) {
    const categories = guild?.channels?.filter((ch: any) => ch.type === 4) || [];

    return (
        <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
            <div
                className="tw-flex tw-cursor-pointer tw-items-center tw-justify-between tw-border-0"
                onClick={() => toggleSection('categories')}
            >
                <span className="tw-flex-1 tw-text-sm">{strings.tickets_categories || 'Categories'}</span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="tw-h-5 tw-w-5 tw-transition-transform tw-duration-300"
                    style={{
                        transform: `rotate(${activeSection.includes('categories') ? '180deg' : '0deg'})`,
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
                    activeSection.includes('categories') ? 'tw-max-h-[1000px]' : 'tw-max-h-0'
                }`}
            >
                <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                <div className="sm:tw-grid-1 tw-grid tw-grid-cols-2 tw-items-center tw-gap-4">
                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_open_category || 'Ticket Open Category'}
                        </label>
                        <Select
                            value={
                                values.category_open
                                    ? categories.find((c) => c.id === values.category_open)
                                        ? {
                                              label: categories.find((c) => c.id === values.category_open).name,
                                              value: values.category_open,
                                          }
                                        : null
                                    : null
                            }
                            onChange={(option) => setFieldValue('category_open', option?.value || null)}
                            options={categories.map((cat: any) => ({
                                label: cat.name,
                                value: cat.id,
                            }))}
                            classNamePrefix="formselect"
                            menuPortalTarget={document.body}
                            styles={CHANNELS_STYLES}
                            isClearable
                            placeholder={strings.tickets_select_category || 'Select a category'}
                        />
                    </div>

                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_close_category || 'Ticket Closed Category'}
                        </label>
                        <Select
                            value={
                                values.category_closed
                                    ? categories.find((c) => c.id === values.category_closed)
                                        ? {
                                              label: categories.find((c) => c.id === values.category_closed).name,
                                              value: values.category_closed,
                                          }
                                        : null
                                    : null
                            }
                            onChange={(option) => setFieldValue('category_closed', option?.value || null)}
                            options={categories.map((cat: any) => ({
                                label: cat.name,
                                value: cat.id,
                            }))}
                            classNamePrefix="formselect"
                            menuPortalTarget={document.body}
                            styles={CHANNELS_STYLES}
                            isClearable
                            placeholder={strings.tickets_select_category || 'Select a category'}
                        />
                    </div>

                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_claimed_category || 'Ticket Claimed Category'}
                        </label>
                        <Select
                            value={
                                values.category_claimed
                                    ? categories.find((c) => c.id === values.category_claimed)
                                        ? {
                                              label: categories.find((c) => c.id === values.category_claimed).name,
                                              value: values.category_claimed,
                                          }
                                        : null
                                    : null
                            }
                            onChange={(option) => setFieldValue('category_claimed', option?.value || null)}
                            options={categories.map((cat: any) => ({
                                label: cat.name,
                                value: cat.id,
                            }))}
                            classNamePrefix="formselect"
                            menuPortalTarget={document.body}
                            styles={CHANNELS_STYLES}
                            isClearable
                            placeholder={strings.tickets_select_category || 'Select a category'}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
}

export default CategoriesSection;
