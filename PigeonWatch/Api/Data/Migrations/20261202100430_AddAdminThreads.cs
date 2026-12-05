using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PigeonWatch.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddAdminThreads : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ADMIN_THREAD",
                columns: table => new
                {
                    ID = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    USER_ID = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    LAST_MESSAGE_AT = table.Column<DateTime>(type: "datetime2", nullable: false),
                    USER_LAST_READ_AT = table.Column<DateTime>(type: "datetime2", nullable: true),
                    ADMIN_LAST_READ_AT = table.Column<DateTime>(type: "datetime2", nullable: true),
                    CREATE_USER = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    CREATE_DATE = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UPDATE_USER = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    UPDATE_DATE = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ADMIN_THREAD", x => x.ID);
                    table.ForeignKey(
                        name: "FK_ADMIN_THREAD_USER_ACCOUNT_USER_ID",
                        column: x => x.USER_ID,
                        principalTable: "USER_ACCOUNT",
                        principalColumn: "ID",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "ADMIN_MESSAGE",
                columns: table => new
                {
                    ID = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    THREAD_ID = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SENDER_ID = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TEXT = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: false),
                    IS_WARNING = table.Column<bool>(type: "bit", nullable: false),
                    ACKNOWLEDGED_AT = table.Column<DateTime>(type: "datetime2", nullable: true),
                    CREATE_USER = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    CREATE_DATE = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UPDATE_USER = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    UPDATE_DATE = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ADMIN_MESSAGE", x => x.ID);
                    table.ForeignKey(
                        name: "FK_ADMIN_MESSAGE_ADMIN_THREAD_THREAD_ID",
                        column: x => x.THREAD_ID,
                        principalTable: "ADMIN_THREAD",
                        principalColumn: "ID",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ADMIN_MESSAGE_USER_ACCOUNT_SENDER_ID",
                        column: x => x.SENDER_ID,
                        principalTable: "USER_ACCOUNT",
                        principalColumn: "ID",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ADMIN_MESSAGE_SENDER_ID",
                table: "ADMIN_MESSAGE",
                column: "SENDER_ID");

            migrationBuilder.CreateIndex(
                name: "IX_ADMIN_MESSAGE_THREAD_ID_CREATE_DATE",
                table: "ADMIN_MESSAGE",
                columns: new[] { "THREAD_ID", "CREATE_DATE" });

            migrationBuilder.CreateIndex(
                name: "IX_ADMIN_THREAD_LAST_MESSAGE_AT",
                table: "ADMIN_THREAD",
                column: "LAST_MESSAGE_AT");

            migrationBuilder.CreateIndex(
                name: "IX_ADMIN_THREAD_USER_ID",
                table: "ADMIN_THREAD",
                column: "USER_ID",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ADMIN_MESSAGE");

            migrationBuilder.DropTable(
                name: "ADMIN_THREAD");
        }
    }
}
