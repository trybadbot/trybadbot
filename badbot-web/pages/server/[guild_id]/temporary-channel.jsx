import { useContext, useState, useRef } from 'react';
import Head from 'next/head';
import Unsaved from '@component/unsaved';
import { Context } from '@script/_context';
import PagesTitle from '@component/PagesTitle';
import strings from '@script/locale';
import Select from 'react-select';
import { CountingComponent } from '@component/fields';
import InfoIconWithText from '@component/InfoIconWithText';
import Command from '@component/Command';
import InterfacePreview from '@component/TempVoice/InterfacePreview';

export default function TempModule() {
    const { guild } = useContext(Context);
    const [state, setStates] = useState({
        new_id: '',
        max: 1,
        time: 3,
        parentID: '',
        users: 0,
        ...guild.temp,
    });
    const [open, setOpen] = useState([1]);
    const interfacePreviewRef = useRef(null);

    const handleOpen = (value) => {
        const index = open.indexOf(value);
        if (index > -1) {
            const newOpen = [...open];
            newOpen.splice(index, 1);
            setOpen(newOpen);
            return;
        }
        setOpen([...open, value]);
    };

    const setState = (newObject) => setStates((prev) => ({ ...prev, ...newObject }));

    return (
        <>
            <PagesTitle
                data={{
                    name: 'temp_description',
                    module: 'temp-module',
                }}
            />
            <Unsaved
                method="temp"
                default={{
                    new_id: '',
                    max: 1,
                    time: 3,
                    parentID: '',
                    users: 0,
                }}
                state={state}
                setStates={setState}
            />
            <Head>
                <title>
                    {'Temporary Channels'} - {guild?.name}
                </title>
            </Head>
            <div>
                <div className="tw-rounded-lg tw-bg-grey-4 tw-px-[20px] tw-py-[24px]">
                    <div className="tw-flex tw-items-center tw-justify-between tw-border-0">
                        <span onClick={() => handleOpen(1)} className="tw-cursor-pointer tw-text-sm">
                            {strings.temp_basic_settings || 'Basic Settings'}
                        </span>
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="tw-h-5 tw-w-5 tw-cursor-pointer tw-transition-transform"
                            style={{
                                transform: `rotate(${open.includes(1) ? '180deg' : '0deg'})`,
                            }}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                            onClick={() => handleOpen(1)}
                        >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                    </div>
                    {open.includes(1) && (
                        <div className="tw-mt-[20px]">
                            <hr className="tw-my-[20px] tw-border-x-0 tw-border-t-0 tw-border-solid tw-bg-grey-1" />
                            <div className="tw-flex tw-flex-col tw-gap-4">
                                <div className="tw-flex tw-w-full tw-justify-between tw-gap-5 sm:tw-flex-col">
                                    <div className="tw-w-[50%] sm:tw-w-full">
                                        <label htmlFor="parentID" className="control-label">
                                            {strings.category}
                                            <InfoIconWithText text={strings.temp_category_description} />
                                        </label>
                                        <Select
                                            id="parentID"
                                            classNamePrefix="formselect"
                                            placeholder={strings.select_placeholder_select}
                                            onChange={(value) => {
                                                setState({ ...state, parentID: value?.value || '' });
                                            }}
                                            value={
                                                state?.parentID &&
                                                guild?.channels
                                                    ?.filter((c) => c.id === state.parentID)
                                                    .map((c) => ({ value: c.id, label: c.name }))[0]
                                            }
                                            options={
                                                guild?.channels
                                                    ?.filter(
                                                        (channel) =>
                                                            channel.type === 4 && channel.id !== state?.parentID,
                                                    )
                                                    .map((channel) => ({
                                                        value: channel.id,
                                                        label: channel.name,
                                                    })) || []
                                            }
                                            noOptionsMessage={() => strings.no_option}
                                            isClearable
                                        />
                                    </div>
                                    <div className="tw-w-[50%] sm:tw-w-full">
                                        <label htmlFor="new_id" className="control-label">
                                            {strings.temp_create_channel}
                                            <InfoIconWithText text={strings.temp_create_channel_description} />
                                        </label>
                                        <Select
                                            id="new_id"
                                            classNamePrefix="formselect"
                                            placeholder={strings.select_placeholder_select}
                                            onChange={(value) => {
                                                setState({ ...state, new_id: value?.value || '' });
                                            }}
                                            value={
                                                state?.new_id &&
                                                guild?.channels
                                                    ?.filter((c) => c.id === state.new_id)
                                                    .map((c) => ({ value: c.id, label: c.name }))[0]
                                            }
                                            options={
                                                guild?.channels
                                                    ?.filter(
                                                        (channel) => channel.type === 2 && channel.id !== state?.new_id,
                                                    )
                                                    .map((channel) => ({
                                                        value: channel.id,
                                                        label: channel.name,
                                                    })) || []
                                            }
                                            noOptionsMessage={() => strings.no_option}
                                            isClearable
                                        />
                                    </div>
                                </div>
                                <div className="tw-flex tw-w-full tw-justify-between tw-gap-5 sm:tw-flex-col">
                                    <div className="tw-w-[50%] sm:tw-w-full">
                                        <label htmlFor="time" className="control-label">
                                            {strings.temp_time}
                                        </label>
                                        <CountingComponent
                                            className="full-width"
                                            max={100}
                                            min={0}
                                            value={state?.time || 0}
                                            onChange={(textLevel) => setState({ ...state, time: parseInt(textLevel) })}
                                        />
                                    </div>
                                    <div className="tw-w-[50%] sm:tw-w-full">
                                        <label htmlFor="max" className="control-label">
                                            {strings.temp_max}
                                        </label>
                                        <CountingComponent
                                            className="full-width"
                                            max={100}
                                            min={0}
                                            value={state?.max || 0}
                                            onChange={(textLevel) => setState({ ...state, max: parseInt(textLevel) })}
                                        />
                                    </div>
                                </div>
                                <div className="tw-w-[49%] sm:tw-w-full">
                                    <label htmlFor="users" className="control-label">
                                        {strings.temp_max_users}
                                    </label>
                                    <CountingComponent
                                        className="full-width"
                                        max={100}
                                        min={0}
                                        value={state?.users || 0}
                                        onChange={(textLevel) => setState({ ...state, users: parseInt(textLevel) })}
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                <div className="tw-mt-6">
                    <Command name="temp" />
                </div>
            </div>

            {/* Interface Preview Section */}
            <InterfacePreview ref={interfacePreviewRef} state={state || {}} setState={setState} isPremium={guild.vip} />
        </>
    );
}
