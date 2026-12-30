export default interface IChangeBackgroundProps {
    type: 'PROFILE' | 'ID';
}

export type StateTypes = {
    status?: '' | 'LOADING' | 'WAITING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'ERROR';
    file?: File | null | string;
    errorMessage?: string;
    nocolor?: boolean;
};
