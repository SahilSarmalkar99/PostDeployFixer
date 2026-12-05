import mongoose from "mongoose";
const {Schema,model}=mongoose;
export const User=model("User",new Schema({name:{type:String,required:true},email:{type:String,unique:true,required:true,lowercase:true},passwordHash:{type:String,default:""},role:{type:String,default:"owner"},plan:{type:String,default:"free"},emailVerified:{type:Boolean,default:false},googleId:String,resetTokenHash:String,resetTokenExpires:Date,subscriptionStatus:{type:String,default:"inactive"},billingProvider:String,billingCustomerId:String,subscriptionId:String,planExpiresAt:Date},{timestamps:true}));
export const Site=model("Site",new Schema({userId:{type:Schema.Types.ObjectId,ref:"User",index:true},name:{type:String,required:true},baseUrl:{type:String,required:true},deployPlatform:{type:String,default:"manual"},webhookSecret:{type:String,required:true},status:{type:String,default:"unknown"},lastRunAt:Date,authConfig:{enabled:{type:Boolean,default:false},loginUrl:String,usernameEncrypted:String,passwordEncrypted:String,usernameSelector:String,passwordSelector:String,submitSelector:String,successSelector:String,successText:String,successUrl:String},alertEmails:[String],statusPage:{enabled:{type:Boolean,default:false},slug:String}},{timestamps:true}));
export const Flow=model("Flow",new Schema({siteId:{type:Schema.Types.ObjectId,ref:"Site",index:true},userId:Schema.Types.ObjectId,name:{type:String,required:true},description:String,steps:[{action:String,selector:String,value:String,description:String}],enabled:{type:Boolean,default:true},createdBy:{type:String,default:"manual"}},{timestamps:true}));
export const Run=model("Run",new Schema({siteId:Schema.Types.ObjectId,flowId:Schema.Types.ObjectId,flowName:String,userId:Schema.Types.ObjectId,trigger:String,status:String,startedAt:Date,finishedAt:Date,durationMs:Number,activeKey:{type:String,unique:true,sparse:true},steps:[Schema.Types.Mixed],summary:String,errorLog:String,failedStep:Schema.Types.Mixed,consoleErrors:[String],finalUrl:String,deployInfo:Schema.Types.Mixed},{timestamps:true}));
export const AlertLog=model("AlertLog",new Schema({siteId:Schema.Types.ObjectId,runId:Schema.Types.ObjectId,to:String,subject:String,status:String,sentAt:Date},{timestamps:true}));
export const Activity=model("Activity",new Schema({userId:{type:Schema.Types.ObjectId,ref:"User",index:true},siteId:{type:Schema.Types.ObjectId,ref:"Site"},provider:String,eventType:String,repo:String,branch:String,commitSha:String,message:String,author:String,occurredAt:{type:Date,index:true},deploymentUrl:String},{timestamps:true}));

export const Usage = model("Usage", new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  weekStart: { type: Date, required: true },
  executions: { type: Number, default: 0, min: 0 }
}, { timestamps: true }));
Usage.schema.index({ userId: 1, weekStart: 1 }, { unique: true });
