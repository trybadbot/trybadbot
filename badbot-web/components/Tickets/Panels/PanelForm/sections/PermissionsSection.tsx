import React from 'react';
import Select from 'react-select';
import { ROLES_STYLES } from '@script/constants';
import strings from '@script/locale';

interface PermissionsSectionProps {
    values: any;
    setFieldValue: (field: string, value: any) => void;
    guild: any;
    activeSection: string[];
    toggleSection: (section: string) => void;
}

function PermissionsSection({ values, setFieldValue, guild, activeSection, toggleSection }: PermissionsSectionProps) {
    return (
        <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
            <div
                className="tw-flex tw-cursor-pointer tw-items-center tw-justify-between tw-border-0"
                onClick={() => toggleSection('permissions')}
            >
                <span className="tw-flex-1 tw-text-sm">{strings.tickets_permissions || 'Permissions & Roles'}</span>
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="tw-h-5 tw-w-5 tw-transition-transform tw-duration-300"
                    style={{
                        transform: `rotate(${activeSection.includes('permissions') ? '180deg' : '0deg'})`,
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
                    activeSection.includes('permissions') ? 'tw-max-h-[1500px]' : 'tw-max-h-0'
                }`}
            >
                <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                <div className="tw-grid tw-grid-cols-2 tw-gap-4 sm:tw-grid-cols-1">
                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_staff_roles || 'Staff Roles'}
                        </label>
                        <Select
                            value={
                                values.staff_roles
                                    ? values.staff_roles
                                          .filter((r: string) => guild?.roles?.some((g: any) => g.id === r))
                                          .map((r: string) => guild?.roles?.find((g: any) => g.id === r))
                                          .filter(Boolean)
                                          .map((r: any) => ({
                                              label: r.name,
                                              value: r.id,
                                              color: r.color,
                                          }))
                                    : []
                            }
                            onChange={(value) =>
                                setFieldValue('staff_roles', value ? value.map((val: any) => val.value) : [])
                            }
                            options={
                                guild?.roles
                                    ? guild.roles
                                          .filter((role: any) => role.id !== guild?.id)
                                          .map((role: any) => ({
                                              label: role.name,
                                              value: role.id,
                                              color: role.color,
                                          }))
                                    : []
                            }
                            classNamePrefix="formselect"
                            menuPortalTarget={document.body}
                            styles={ROLES_STYLES}
                            isMulti
                        />
                    </div>

                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_admin_roles || 'Admin Roles'}
                        </label>
                        <Select
                            value={
                                values.admin_roles
                                    ? values.admin_roles
                                          .filter((r: string) => guild?.roles?.some((g: any) => g.id === r))
                                          .map((r: string) => guild?.roles?.find((g: any) => g.id === r))
                                          .filter(Boolean)
                                          .map((r: any) => ({
                                              label: r.name,
                                              value: r.id,
                                              color: r.color,
                                          }))
                                    : []
                            }
                            onChange={(value) =>
                                setFieldValue('admin_roles', value ? value.map((val: any) => val.value) : [])
                            }
                            options={
                                guild?.roles
                                    ? guild.roles
                                          .filter((role: any) => role.id !== guild?.id)
                                          .map((role: any) => ({
                                              label: role.name,
                                              value: role.id,
                                              color: role.color,
                                          }))
                                    : []
                            }
                            classNamePrefix="formselect"
                            menuPortalTarget={document.body}
                            styles={ROLES_STYLES}
                            isMulti
                        />
                    </div>

                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_blacklisted_roles || 'Blacklisted Roles'}
                        </label>
                        <Select
                            value={
                                values.blacklisted_roles
                                    ? values.blacklisted_roles
                                          .filter((r: string) => guild?.roles?.some((g: any) => g.id === r))
                                          .map((r: string) => guild?.roles?.find((g: any) => g.id === r))
                                          .filter(Boolean)
                                          .map((r: any) => ({
                                              label: r.name,
                                              value: r.id,
                                              color: r.color,
                                          }))
                                    : []
                            }
                            onChange={(value) =>
                                setFieldValue('blacklisted_roles', value ? value.map((val: any) => val.value) : [])
                            }
                            options={
                                guild?.roles
                                    ? guild.roles
                                          .filter((role: any) => role.id !== guild?.id)
                                          .map((role: any) => ({
                                              label: role.name,
                                              value: role.id,
                                              color: role.color,
                                          }))
                                    : []
                            }
                            classNamePrefix="formselect"
                            menuPortalTarget={document.body}
                            styles={ROLES_STYLES}
                            isMulti
                        />
                    </div>

                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_whitelisted_roles || 'Whitelisted Roles'}
                        </label>
                        <Select
                            value={
                                values.whitelisted_roles
                                    ? values.whitelisted_roles
                                          .filter((r: string) => guild?.roles?.some((g: any) => g.id === r))
                                          .map((r: string) => guild?.roles?.find((g: any) => g.id === r))
                                          .filter(Boolean)
                                          .map((r: any) => ({
                                              label: r.name,
                                              value: r.id,
                                              color: r.color,
                                          }))
                                    : []
                            }
                            onChange={(value) =>
                                setFieldValue('whitelisted_roles', value ? value.map((val: any) => val.value) : [])
                            }
                            options={
                                guild?.roles
                                    ? guild.roles
                                          .filter((role: any) => role.id !== guild?.id)
                                          .map((role: any) => ({
                                              label: role.name,
                                              value: role.id,
                                              color: role.color,
                                          }))
                                    : []
                            }
                            classNamePrefix="formselect"
                            menuPortalTarget={document.body}
                            styles={ROLES_STYLES}
                            isMulti
                        />
                    </div>

                    <div>
                        <label className="tw-mb-2 tw-block tw-text-sm tw-text-grey-text2">
                            {strings.tickets_ping_roles || 'Ping Roles'}
                        </label>
                        <Select
                            value={
                                values.ping_roles
                                    ? values.ping_roles
                                          .filter((r: string) => guild?.roles?.some((g: any) => g.id === r))
                                          .map((r: string) => guild?.roles?.find((g: any) => g.id === r))
                                          .filter(Boolean)
                                          .map((r: any) => ({
                                              label: r.name,
                                              value: r.id,
                                              color: r.color,
                                          }))
                                    : []
                            }
                            onChange={(value) =>
                                setFieldValue('ping_roles', value ? value.map((val: any) => val.value) : [])
                            }
                            options={
                                guild?.roles
                                    ? guild.roles
                                          .filter((role: any) => role.id !== guild?.id)
                                          .map((role: any) => ({
                                              label: role.name,
                                              value: role.id,
                                              color: role.color,
                                          }))
                                    : []
                            }
                            classNamePrefix="formselect"
                            menuPortalTarget={document.body}
                            styles={ROLES_STYLES}
                            isMulti
                        />
                    </div>
                </div>
            </div>
        </div>
    );
}

export default PermissionsSection;
