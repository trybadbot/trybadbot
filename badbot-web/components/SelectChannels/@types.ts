export type ISelectedChannels = {
    label: string;
    value: string;
};

export default interface ISelectChannelsProps {
    handleChange: (value: ISelectedChannels | ISelectedChannels[]) => void;
    handleRemove: (value: ISelectedChannels) => void;
    selectedValue: ISelectedChannels[] | ISelectedChannels;
    isMulti?: boolean;
    isDisabled?: boolean;
    placeholder?: string;
    errorMessage?: string;
}
