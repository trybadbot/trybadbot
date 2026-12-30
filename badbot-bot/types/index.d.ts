import Eris from "eris";

declare global {
   var botnumber: number;
   var clusterID: number;
   var getIp: Function;
   var userId: string;
}

declare module 'eris' {
   interface Client {
      getUser: Function;
      SpamDetector?: Map;
      voice: Node;
      options?: Eris.ClientOptions;
      _token ?: string;
   }
   interface Message {
      args: string[];
      embedMessage?: Function;
      reply: TextableChannel['createMessage'];
   }
   interface Guild {
      getMember: (id: string) => Promise<Member | undefined>;
      getRole?: (nameOrId: string) => Role | false;
      client: Eris.Client;
      me: Eris.Member;
   }
   interface ShardManager  {
      _readyPacketCB?: Function;
   }
   interface Interaction {
      delete?: Function;
      edit?: Function;
      reply?(content: Eris.InteractionContent, file?: Eris.FileContent): Promise<this | void>;
      createFollowup ?: Function;
      editOriginalMessage ?: Function;
      deleteOriginalMessage ?: Function;
      editMessage ?: Function;
      createMessage?: Function;
   }
   interface Member {
      position: number;
      /** Whether this user was just banned from the server. Useful for ignoring member leave events when they didn't leave but were removed. */
      banned?: boolean;
   }
}


export {};