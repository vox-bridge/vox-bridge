const mongoose = require("mongoose");

const connectDB = async () => {
    try {
        const conn = await mongoose.connect(process.env.MONGO_URI || process.env.ATLAS_URI);
        console.log(`MongoDB Atlas Connected: ${conn.connection.host}`);
    }
    catch(error){
        console.error("MongoDB connection failed:", error.message);
        process.exit(1);
    }
};

module.exports = connectDB;
